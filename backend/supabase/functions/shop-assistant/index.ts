/**
 * shop-assistant — the AI answers the latest customer message of a "Chat với cửa hàng" conversation.
 * Called by the app right after the customer sends a message: POST { conversation_id } with the user's JWT.
 *
 * Secrets (Supabase → Edge Functions → Secrets):
 *   GEMINI_API_KEY      required (Google AI Studio key)
 *   GEMINI_MODEL        optional, default "gemini-3.8-flash"
 *   GEMINI_FALLBACK_MODELS optional, default "gemini-3.6-flash,gemini-3.5-flash-lite": tried in order when the
 *                       main model is overloaded (503), out of quota (429) or too slow; "none" to disable
 *   GEMINI_THINKING     optional, default "low" (fast chat); "medium" / "high" / "minimal", or "off" to not send it
 *   GEMINI_TIMEOUT_MS   optional, default 45000 per Gemini request
 *   AI_MAX_PER_HOUR     optional, default 30 answers per customer per hour
 *   SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
 *   If the project only has the new keys, set SB_PUBLISHABLE_KEY / SB_SECRET_KEY instead.
 *
 * Database: migrations 11 (chat) and 13 (assistant). Reads go through the customer's client (RLS);
 * only post_assistant_message / handoff_to_staff / ai_usage use the service role.
 */
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { isBusy, runWithFallback } from './providers/fallback.ts';
import { createGeminiProvider } from './providers/gemini.ts';
import type { AssistantProvider, ChatTurn } from './providers/types.ts';
import { customerContext, SYSTEM_PROMPT } from './prompt.ts';
import { executeTool, productsMentioned, TOOLS } from './tools.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json' } });
const env = (...names: string[]) => names.map(name => Deno.env.get(name)).find(Boolean) ?? '';

const HISTORY_LIMIT = 20;   // last messages sent to the model
const MAX_STEPS = 6;        // model round-trips per answer (tool rounds included)

const TOTAL_MS = 120_000;   // whole request incl. fallbacks (Edge Functions stop at ~150 s)

/** Main model first, then the fallbacks (no duplicates). Each gets the time left of TOTAL_MS. */
function providers(started: number): AssistantProvider[] {
  const key = env('GEMINI_API_KEY');
  if (!key) return [];
  const thinking = env('GEMINI_THINKING').toLowerCase() || 'low';
  const main = env('GEMINI_MODEL') || 'gemini-3.8-flash';
  const fallbackSetting = env('GEMINI_FALLBACK_MODELS');
  const fallbacks = fallbackSetting.toLowerCase() === 'none' ? []
    : (fallbackSetting || 'gemini-3.6-flash,gemini-3.5-flash-lite').split(',').map(m => m.trim()).filter(Boolean);
  const timeoutMs = Number(env('GEMINI_TIMEOUT_MS')) || 45_000;
  return [...new Set([main, ...fallbacks])].map((model): AssistantProvider => ({
    name: 'gemini',
    model,
    // the time budget is computed when this model's turn comes, so fallbacks only get what is left
    run: input => createGeminiProvider(key, model, {
      thinkingLevel: thinking === 'off' ? null : thinking,   // "low" is accepted by every Gemini 3.x Flash model
      timeoutMs,
      totalMs: Math.max(5_000, TOTAL_MS - (Date.now() - started)),
    }).run(input),
  }));
}

type Message = { sender_role: 'customer' | 'staff' | 'assistant'; body: string; product_id: string | null; order_id: string | null };

/** Visible conversation → provider-neutral turns; attachments become short notes the model can act on. */
function toTurns(messages: Message[], context: string): ChatTurn[] {
  const turns: ChatTurn[] = [];
  for (const m of messages) {
    if (m.sender_role === 'customer') {
      const notes = [m.product_id && `[Khách đính kèm sản phẩm product_id=${m.product_id}]`, m.order_id && `[Khách hỏi về một đơn hàng của mình]`].filter(Boolean);
      turns.push({ role: 'user', text: [m.body, ...notes].join('\n') });
    } else {
      turns.push({ role: 'assistant', text: (m.sender_role === 'staff' ? '[Nhân viên cửa hàng] ' : '') + m.body });
    }
  }
  const first = turns.findIndex(t => t.role === 'user');
  if (first >= 0 && context) turns[first] = { ...turns[first], text: context + turns[first].text };
  return turns;
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const url = env('SUPABASE_URL');
  const publicKey = env('SUPABASE_ANON_KEY', 'SB_PUBLISHABLE_KEY');
  const secretKey = env('SUPABASE_SERVICE_ROLE_KEY', 'SB_SECRET_KEY');
  const authorization = req.headers.get('Authorization') ?? '';
  if (!url || !publicKey || !secretKey) return json({ error: 'Server is missing Supabase keys' }, 500);
  if (!authorization.startsWith('Bearer ')) return json({ error: 'Not authenticated' }, 401);

  const db: SupabaseClient = createClient(url, publicKey, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const admin: SupabaseClient = createClient(url, secretKey, { auth: { persistSession: false } });

  const { data: { user } } = await db.auth.getUser();
  if (!user) return json({ error: 'Not authenticated' }, 401);
  const { conversation_id: conversationId } = await req.json().catch(() => ({})) as { conversation_id?: string };
  if (!conversationId) return json({ error: 'conversation_id is required' }, 400);

  const { data: conv } = await db.from('support_conversations').select('id, customer_id, status, handled_by').eq('id', conversationId).maybeSingle();
  if (!conv || conv.customer_id !== user.id) return json({ error: 'Conversation not found' }, 404);
  if (conv.status !== 'open' || conv.handled_by !== 'ai') return json({ status: 'skipped', reason: 'not handled by the assistant' });

  const started = Date.now();
  const models = providers(started);
  const ai = models[0] ?? null;
  const log = (row: Record<string, unknown>) => admin.from('ai_usage').insert({
    conversation_id: conversationId, user_id: user.id, provider: ai?.name ?? 'none', model: ai?.model ?? 'none',
    latency_ms: Date.now() - started, ...row,
  }).then(() => undefined, () => undefined);
  const handoff = async (reason: string) => { await admin.rpc('handoff_to_staff', { p_conversation_id: conversationId, p_reason: reason }); };

  if (!ai) { await handoff('ai_error'); await log({ outcome: 'error', error: 'GEMINI_API_KEY is not set' }); return json({ status: 'handoff', reason: 'no_api_key' }); }

  // Free-tier friendly: cap answers per customer per hour, then let staff take over.
  const limit = Number(env('AI_MAX_PER_HOUR')) || 30;
  const { count } = await admin.from('ai_usage').select('id', { count: 'exact', head: true })
    .eq('user_id', user.id).gte('created_at', new Date(Date.now() - 3_600_000).toISOString());
  if ((count ?? 0) >= limit) { await handoff('rate_limited'); await log({ outcome: 'rate_limited' }); return json({ status: 'handoff', reason: 'rate_limited' }); }

  const { data: recent } = await db.from('support_messages').select('sender_role, body, product_id, order_id')
    .eq('conversation_id', conversationId).order('created_at', { ascending: false }).limit(HISTORY_LIMIT);
  const messages = ((recent ?? []) as Message[]).reverse();
  if (messages[messages.length - 1]?.sender_role !== 'customer') return json({ status: 'skipped', reason: 'nothing new to answer' });

  const { data: profile } = await db.from('profiles').select('full_name, gender, height_cm, weight_kg').eq('id', user.id).maybeSingle();
  // filled by tools during the run: product / order cards shown with the reply, and a handoff request
  const state = { cards: [] as string[], order: null as string | null, handoff: null as string | null,
    seen: new Map<string, string>() };   // product id → name, from tool results
  const toolContext = {
    db, profile, handoff: (reason: string) => { state.handoff = reason; },
    showProducts: (ids: string[]) => { state.cards = [...new Set([...state.cards, ...ids])].slice(0, 3); },
    showOrder: (id: string) => { state.order = id; },
    seeProducts: (list: { id: string; name: string }[]) => { for (const p of list) state.seen.set(p.id, p.name); },
  };

  try {
    const result = await runWithFallback(models, {
      system: SYSTEM_PROMPT,
      turns: toTurns(messages, customerContext(profile)),
      tools: TOOLS,
      maxSteps: MAX_STEPS,
      runTool: call => executeTool(call, toolContext),
    }, () => { state.cards = []; state.order = null; state.handoff = null; state.seen.clear(); });   // a new model starts clean
    // model = the one that answered; error keeps the failed attempts (e.g. "gemini-3.8-flash: Gemini 503 …") for diagnosis
    const usage = { model: result.model, input_tokens: result.inputTokens, output_tokens: result.outputTokens, tool_calls: result.toolCalls,
      error: result.attempts.length > 1 ? result.attempts.join(' | ').slice(0, 500) : null };
    if (state.handoff) {
      await handoff(state.handoff);
      await log({ ...usage, outcome: 'handoff' });
      return json({ status: 'handoff', reason: state.handoff });
    }
    if (!result.text) {
      await handoff('ai_error');
      await log({ ...usage, outcome: 'error', error: 'empty answer' });
      return json({ status: 'handoff', reason: 'empty_answer' });
    }
    // Cards the model chose first, then products it named in the answer but forgot to show (max 3).
    const mentioned = productsMentioned(result.text, [...state.seen].map(([id, name]) => ({ id, name })));
    state.cards = [...new Set([...state.cards, ...mentioned])].slice(0, 3);
    // file 15: several product cards + an order card; before that migration, fall back to one product card
    let { error } = await admin.rpc('post_assistant_reply', {
      p_conversation_id: conversationId, p_body: result.text, p_product_ids: state.cards, p_order_id: state.order });
    if (error?.code === 'PGRST202') {
      ({ error } = await admin.rpc('post_assistant_message', { p_conversation_id: conversationId, p_body: result.text, p_product_id: state.cards[0] ?? null }));
    }
    if (error) throw new Error('post_assistant_reply: ' + error.message);
    await log({ ...usage, outcome: 'answered' });
    return json({ status: 'answered' });
  } catch (error) {
    const busy = isBusy(error);
    await handoff(busy ? 'ai_busy' : 'ai_error').catch(() => undefined);
    await log({ outcome: 'error', error: (error instanceof Error ? error.message : String(error)).slice(0, 500) });
    return json({ status: 'handoff', reason: busy ? 'ai_busy' : 'ai_error' });
  }
});
