/**
 * Gemini API (generateContent, REST) with function calling.
 * Docs: https://ai.google.dev/gemini-api/docs/function-calling (now served from aistudio.google.com/docs).
 * - Auth header: x-goog-api-key.
 * - The model's content (including thoughtSignature on functionCall parts) is echoed back VERBATIM
 *   on the next request; rebuilding those parts breaks multi-turn tool use.
 * - temperature is left unset (ignored on Gemini 3.6 Flash and newer).
 * - Thinking: Gemini 3.x thinks before answering (3.8 Flash default "medium"); Google recommends "low" for real-time chat.
 *   Sent as generationConfig.thinkingConfig.thinkingLevel; if the API rejects that field (400), the call is retried without it.
 * - maxOutputTokens includes thinking tokens, so it is kept generous.
 */
import { ProviderError, type AssistantProvider, type ChatTurn, type RunInput, type RunResult } from './types.ts';

const BASE = 'https://generativelanguage.googleapis.com/v1beta/models/';

export type GeminiOptions = {
  /** "low" (default) | "medium" | "high" | "minimal" (not on 3.8 Flash); null = do not send */
  thinkingLevel?: string | null;
  /** per request (default 45 s) */
  timeoutMs?: number;
  /** whole answer incl. tool rounds (default 110 s; Edge Functions stop at ~150 s) */
  totalMs?: number;
};

type Part = {
  text?: string;
  thought?: boolean;
  thoughtSignature?: string;
  functionCall?: { name: string; args?: Record<string, unknown>; id?: string };
  functionResponse?: { name: string; id?: string; response: Record<string, unknown> };
};
type Content = { role: 'user' | 'model'; parts: Part[] };
type GenerateResponse = {
  candidates?: { content?: Content; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number; toolUsePromptTokenCount?: number };
};

/** Gemini wants user/model turns; merge consecutive same-role turns and start with the user. */
export function toContents(turns: ChatTurn[]): Content[] {
  const contents: Content[] = [];
  for (const turn of turns) {
    const role = turn.role === 'user' ? 'user' : 'model';
    const last = contents[contents.length - 1];
    if (last?.role === role) last.parts.push({ text: turn.text });
    else contents.push({ role, parts: [{ text: turn.text }] });
  }
  while (contents[0]?.role === 'model') contents.shift();
  return contents;
}

export function createGeminiProvider(apiKey: string, model: string, options: GeminiOptions = {}): AssistantProvider {
  const timeoutMs = options.timeoutMs ?? 45_000;
  const totalMs = options.totalMs ?? 110_000;
  return {
    name: 'gemini',
    model,
    async run({ system, turns, tools, runTool, maxSteps }: RunInput): Promise<RunResult> {
      const contents = toContents(turns);
      if (!contents.length) throw new ProviderError('No user message to answer', 0, false);
      let inputTokens = 0, outputTokens = 0, toolCalls = 0;
      let thinkingLevel = options.thinkingLevel === undefined ? 'low' : options.thinkingLevel;
      const deadline = Date.now() + totalMs;

      for (let step = 0; step < maxSteps; step++) {
        const remaining = deadline - Date.now();
        if (remaining < 3_000) throw new ProviderError(`Gemini took longer than ${Math.round(totalMs / 1000)} s in total`, 0, true);
        const generationConfig: Record<string, unknown> = { maxOutputTokens: 4096 };
        if (thinkingLevel) generationConfig.thinkingConfig = { thinkingLevel };
        const response = await fetch(BASE + encodeURIComponent(model) + ':generateContent', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: system }] },
            contents,
            tools: [{ functionDeclarations: tools.map(t => ({ name: t.name, description: t.description, parametersJsonSchema: t.parameters })) }],
            generationConfig,
          }),
          signal: AbortSignal.timeout(Math.min(timeoutMs, remaining)),
        }).catch(error => { throw new ProviderError(`Gemini request failed after ${Math.round(Math.min(timeoutMs, remaining) / 1000)} s limit: ` + String(error), 0, true); });

        if (!response.ok) {
          const detail = (await response.text().catch(() => '')).slice(0, 400);
          // The thinking field / level is not accepted by this model or endpoint: retry this step without it.
          if (response.status === 400 && thinkingLevel && /thinking/i.test(detail)) { thinkingLevel = null; step--; continue; }
          // 429 RESOURCE_EXHAUSTED = free-tier limit; 5xx = temporary
          throw new ProviderError(`Gemini ${response.status}: ${detail}`, response.status, response.status === 429 || response.status >= 500);
        }
        const data = await response.json() as GenerateResponse;
        const usage = data.usageMetadata ?? {};
        inputTokens += (usage.promptTokenCount ?? 0) + (usage.toolUsePromptTokenCount ?? 0);
        outputTokens += (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0);

        const content = data.candidates?.[0]?.content;
        if (!content?.parts?.length) {
          const reason = data.promptFeedback?.blockReason ?? data.candidates?.[0]?.finishReason ?? 'EMPTY';
          throw new ProviderError('Gemini returned no content: ' + reason, 200, false);
        }

        const calls = content.parts.filter(part => part.functionCall);
        if (!calls.length) {
          const text = content.parts.filter(part => typeof part.text === 'string' && !part.thought).map(part => part.text).join('').trim();
          return { text, inputTokens, outputTokens, toolCalls };
        }

        // Echo the model turn exactly as received (keeps thought signatures), then answer every call in one user turn.
        contents.push({ role: 'model', parts: content.parts });
        const results = await Promise.all(calls.map(async part => {
          const call = part.functionCall!;
          const result = await runTool({ name: call.name, args: call.args ?? {} });
          const functionResponse: Part['functionResponse'] = { name: call.name, response: { result } };
          if (call.id) functionResponse!.id = call.id;
          return { functionResponse } satisfies Part;
        }));
        toolCalls += calls.length;
        contents.push({ role: 'user', parts: results });
      }
      throw new ProviderError(`Gemini used more than ${maxSteps} tool rounds`, 0, false);
    },
  };
}
