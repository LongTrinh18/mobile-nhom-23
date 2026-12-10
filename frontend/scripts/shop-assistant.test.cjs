// AI assistant Edge Function (backend/supabase/functions/shop-assistant): Gemini protocol + tools, with fakes.
// No network and no API key needed. Run: npm run test:assistant
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const fnDir = path.join(__dirname, '../../backend/supabase/functions/shop-assistant');

const shared = new Map(); // one module instance per file, so instanceof works across modules
function load(file, cache = shared) {
  if (cache.has(file)) return cache.get(file).exports;
  const mod = new Module(file, module);
  cache.set(file, mod); mod.filename = file; mod.paths = module.paths;
  mod.require = name => name.startsWith('.') ? load(path.resolve(path.dirname(file), name), cache) : require(name);
  const out = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, verbatimModuleSyntax: false }, fileName: file });
  mod._compile(out.outputText, file);
  return mod.exports;
}
const gemini = load(path.join(fnDir, 'providers/gemini.ts'));
const { ProviderError } = load(path.join(fnDir, 'providers/types.ts'));
const tools = load(path.join(fnDir, 'tools.ts'));

/** Replays canned Gemini responses and records every request body. */
function fakeFetch(responses) {
  const requests = [];
  global.fetch = async (url, init) => {
    requests.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    const next = responses.shift();
    if (next.status && next.status !== 200) return { ok: false, status: next.status, text: async () => JSON.stringify(next.body ?? {}) };
    return { ok: true, status: 200, json: async () => next };
  };
  return requests;
}

test('gemini: tool round-trip echoes the model turn verbatim (thought signature) and matches call ids', async () => {
  const signed = { functionCall: { name: 'check_stock', args: { product_id: 'p1', size: 'M' }, id: 'c1' }, thoughtSignature: 'SIG-123' };
  const requests = fakeFetch([
    { candidates: [{ content: { role: 'model', parts: [signed] } }], usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 10, thoughtsTokenCount: 5 } },
    { candidates: [{ content: { role: 'model', parts: [{ text: 'Còn ', thought: false }, { text: 'nghĩ...', thought: true }, { text: '3 cái ở Quận 1.' }] } }],
      usageMetadata: { promptTokenCount: 150, candidatesTokenCount: 12 } },
  ]);
  const calls = [];
  const ai = gemini.createGeminiProvider('KEY', 'gemini-3.8-flash');
  const result = await ai.run({
    system: 'SYS', maxSteps: 4, tools: [{ name: 'check_stock', description: 'd', parameters: { type: 'object', properties: {} } }],
    turns: [{ role: 'assistant', text: 'Xin chào (bị bỏ vì đứng đầu)' }, { role: 'user', text: 'Áo' }, { role: 'user', text: 'size M còn không?' }],
    runTool: async call => { calls.push(call); return { available: 3 }; },
  });
  assert.equal(result.text, 'Còn 3 cái ở Quận 1.', 'thought parts are not shown to the customer');
  assert.deepEqual([result.inputTokens, result.outputTokens, result.toolCalls], [250, 27, 1]);
  assert.deepEqual(calls, [{ name: 'check_stock', args: { product_id: 'p1', size: 'M' } }]);

  assert.match(requests[0].url, /models\/gemini-3\.8-flash:generateContent$/);
  assert.equal(requests[0].headers['x-goog-api-key'], 'KEY');
  assert.deepEqual(requests[0].body.systemInstruction, { parts: [{ text: 'SYS' }] });
  assert.deepEqual(requests[0].body.contents, [{ role: 'user', parts: [{ text: 'Áo' }, { text: 'size M còn không?' }] }], 'merged, starts with the user');
  assert.ok(requests[0].body.tools[0].functionDeclarations[0].parametersJsonSchema);
  assert.equal(requests[0].body.generationConfig.temperature, undefined);

  const second = requests[1].body.contents;
  assert.deepEqual(second[1], { role: 'model', parts: [signed] }, 'model turn echoed unchanged');
  assert.deepEqual(second[2], { role: 'user', parts: [{ functionResponse: { name: 'check_stock', id: 'c1', response: { result: { available: 3 } } } }] });
});

test('gemini: 429 is a retryable busy error; empty / blocked answers and endless tool loops fail cleanly', async () => {
  const ai = gemini.createGeminiProvider('KEY', 'm');
  const base = { system: 's', tools: [], turns: [{ role: 'user', text: 'hi' }], runTool: async () => ({}) };
  fakeFetch([{ status: 429, body: { error: { status: 'RESOURCE_EXHAUSTED' } } }]);
  await assert.rejects(ai.run({ ...base, maxSteps: 2 }), error => error instanceof ProviderError && error.status === 429 && error.retryable);
  fakeFetch([{ promptFeedback: { blockReason: 'SAFETY' } }]);
  await assert.rejects(ai.run({ ...base, maxSteps: 2 }), /SAFETY/);
  const loop = { candidates: [{ content: { role: 'model', parts: [{ functionCall: { name: 'x', args: {} } }] } }] };
  fakeFetch([loop, loop]);
  await assert.rejects(ai.run({ ...base, maxSteps: 2 }), /more than 2 tool rounds/);
  assert.deepEqual(gemini.toContents([{ role: 'assistant', text: 'a' }]), [], 'nothing to answer without a user turn');
});

// ---- tools on a tiny in-memory "database" (same query-builder calls as supabase-js) ----
function fakeDb(tables) {
  return { from(table) {
    let rows = [...(tables[table] ?? [])];
    const q = {
      select() { return q; }, order() { return q; },
      eq(col, val) { rows = rows.filter(r => r[col] === val); return q; },
      neq(col, val) { rows = rows.filter(r => r[col] !== val); return q; },
      in(col, vals) { rows = rows.filter(r => vals.includes(r[col])); return q; },
      contains(col, vals) { rows = rows.filter(r => vals.every(v => (r[col] ?? []).includes(v))); return q; },
      containedBy(col, vals) { rows = rows.filter(r => (r[col] ?? []).every(v => vals.includes(v))); return q; },
      limit(n) { rows = rows.slice(0, n); return q; },
      maybeSingle() { return Promise.resolve({ data: rows[0] ?? null, error: null }); },
      then(resolve) { return Promise.resolve({ data: rows, error: null }).then(resolve); },
    };
    return q;
  } };
}
const db = fakeDb({
  products: [
    { id: 'tee', name: 'Áo thun cotton cổ tròn', description: 'Thun mát', base_price: 199000, sale_price: 149000, category_id: 'cat-tee', customer_group: 'unisex', is_active: true, category: { name: 'Áo thun', gender: 'unisex' } },
    { id: 'jean', name: 'Quần jean slim', description: '', base_price: 499000, sale_price: null, category_id: 'cat-jean', customer_group: 'men', is_active: true, category: { name: 'Quần jean', gender: 'men' } },
  ],
  product_variants: [
    { id: 'v1', product_id: 'tee', size: 'M', color_name: 'Đen', color_code: 'black', is_active: true },
    { id: 'v2', product_id: 'tee', size: 'L', color_name: 'Đen', color_code: 'black', is_active: true },
  ],
  size_charts: [
    { category_id: 'cat-tee', product_id: null, size: 'M', height_min_cm: 165, height_max_cm: 172, weight_min_kg: 55, weight_max_kg: 65 },
    { category_id: 'cat-tee', product_id: null, size: 'L', height_min_cm: 172, height_max_cm: 180, weight_min_kg: 65, weight_max_kg: 75 },
  ],
  v_inventory_available: [{ variant_id: 'v1', branch_id: 'b1', available_quantity: 3 }],
  branches: [{ id: 'b1', name: 'Chi nhánh Quận 1', is_active: true }, { id: 'b2', name: 'Chi nhánh Quận 7', is_active: true }],
  orders: [{ id: 'order-1', order_code: 'DH-1', status: 'shipping', fulfillment_type: 'delivery', total_amount: 179000, created_at: '2026-11-20', pickup_deadline: null,
    branch: { name: 'Chi nhánh Quận 1' }, customer_phone: '0912345678', delivery_address: '1 Lê Lợi' }],
  association_rules: [],
});
const ctx = (extra = {}) => ({ db, profile: { height_cm: 170, weight_kg: 60, gender: 'male' }, showProducts: () => {}, showOrder: () => {}, handoff: () => {}, ...extra });
const call = (name, args = {}, c = ctx()) => tools.executeTool({ name, args }, c);

test('tools: a single product cannot trigger a multi-product Apriori rule', async () => {
  const database = fakeDb({
    products: [
      { id: 'tee', category_id: 'shirts', is_active: true, base_price: 100 },
      { id: 'jeans', category_id: 'trousers', is_active: true, base_price: 200 },
      { id: 'jacket', category_id: 'shirts', is_active: true, base_price: 300 },
    ],
    association_rules: [{ antecedent_ids: ['tee', 'jeans'], consequent_ids: ['jacket'], confidence: 1, lift: 3 }],
  });
  const result = await call('get_frequently_bought_with', { product_id: 'tee' }, ctx({ db: database }));
  assert.equal(result.source, 'fallback');
  assert.deepEqual(result.products.map(product => product.id), ['jeans']);
});

test('tools: search ignores Vietnamese accents and filters by price', async () => {
  const found = await call('search_products', { query: 'ao thun' });
  assert.deepEqual(found.products.map(p => [p.id, p.price_vnd, p.original_price_vnd]), [['tee', 149000, 199000]]);
  assert.deepEqual(found.products[0].sizes, ['M', 'L']);
  assert.equal((await call('search_products', { query: 'quần', max_price: 300000 })).count, 0);
});

test('tools: size comes from the size chart, using the profile when no numbers are given', async () => {
  const fromProfile = await call('recommend_size', { product_id: 'tee' });
  assert.equal(fromProfile.recommended_size, 'M');
  assert.equal(fromProfile.exact_match, true);
  assert.equal(fromProfile.from_profile, true);
  const between = await call('recommend_size', { product_id: 'tee', height_cm: 172, weight_kg: 66 });
  assert.equal(between.recommended_size, 'L');
  const unknown = await call('recommend_size', { product_id: 'tee' }, ctx({ profile: null }));
  assert.match(unknown.need, /chiều cao/);
});

test('tools: stock per store, order status without phone/address, side effects and errors', async () => {
  const stock = await call('check_stock', { product_id: 'tee', color: 'den', size: 'm' });
  assert.deepEqual(stock.variants[0].stores, [{ store: 'Chi nhánh Quận 1', available: 3 }, { store: 'Chi nhánh Quận 7', available: 0 }]);
  const order = await call('get_order_status', {});
  assert.equal(order.status, 'shipping');
  assert.ok(!JSON.stringify(order).includes('0912345678') && !JSON.stringify(order).includes('Lê Lợi'), 'no personal data sent to the model');
  let shown = null, handed = null, orderCard = null;
  const c = ctx({ showProducts: ids => { shown = ids; }, showOrder: id => { orderCard = id; }, handoff: reason => { handed = reason; } });
  const cards = await call('show_products', { product_ids: ['jean', 'nope', 'tee', 'jean', 'x', 'y'] }, c);
  await call('handoff_to_staff', { reason: 'khiếu nại' }, c);
  assert.deepEqual([shown, handed], [['jean', 'tee'], 'khiếu nại'], 'unknown ids dropped, order kept, max 3 asked');
  assert.equal(cards.shown, 2);
  await call('get_order_status', {}, c);
  assert.equal(orderCard, 'order-1', 'looking up an order attaches its card');
  assert.match((await call('show_products', { product_ids: ['nope'] })).error, /Không tìm thấy/);
  assert.match((await call('show_products', {})).error, /ít nhất 1/);
  assert.match((await call('nope')).error, /không tồn tại/);
  const outfit = await call('get_frequently_bought_with', { product_id: 'tee' });
  assert.deepEqual([outfit.source, outfit.products.map(p => p.id)], ['fallback', ['jean']]);
  assert.ok(tools.TOOLS.every(t => t.parameters.type === 'object' && t.description));
});

test('gemini: sends a low thinking level by default and retries without it if the API rejects the field', async () => {
  const ok = { candidates: [{ content: { role: 'model', parts: [{ text: 'Dạ' }] } }] };
  let requests = fakeFetch([{ status: 400, body: { error: { message: 'Invalid JSON payload received. Unknown name "thinkingLevel" at generation_config.thinking_config' } } }, ok]);
  const ai = gemini.createGeminiProvider('KEY', 'gemini-3.8-flash');
  const result = await ai.run({ system: 's', tools: [], turns: [{ role: 'user', text: 'hi' }], maxSteps: 2, runTool: async () => ({}) });
  assert.equal(result.text, 'Dạ', 'the retry does not use up a tool step');
  assert.deepEqual(requests[0].body.generationConfig, { maxOutputTokens: 4096, thinkingConfig: { thinkingLevel: 'low' } });
  assert.deepEqual(requests[1].body.generationConfig, { maxOutputTokens: 4096 });

  requests = fakeFetch([ok]);
  await gemini.createGeminiProvider('KEY', 'm', { thinkingLevel: null }).run({ system: 's', tools: [], turns: [{ role: 'user', text: 'hi' }], maxSteps: 1, runTool: async () => ({}) });
  assert.equal(requests[0].body.generationConfig.thinkingConfig, undefined, 'thinking can be turned off (GEMINI_THINKING=off)');

  fakeFetch([{ status: 400, body: { error: { message: 'Invalid value at contents' } } }]);
  await assert.rejects(ai.run({ system: 's', tools: [], turns: [{ role: 'user', text: 'hi' }], maxSteps: 2, runTool: async () => ({}) }), /Gemini 400/,
    'other 400s are real errors, not retried');
});

test('gemini: a request that never answers fails with a clear timeout', async () => {
  // AbortSignal.timeout timers do not keep Node alive: hold the event loop open until the abort fires
  global.fetch = (_url, init) => new Promise((_resolve, reject) => {
    const keepAlive = setTimeout(() => {}, 5_000);
    init.signal.addEventListener('abort', () => { clearTimeout(keepAlive); reject(init.signal.reason); });
  });
  const ai = gemini.createGeminiProvider('KEY', 'm', { timeoutMs: 50, totalMs: 10_000 });
  await assert.rejects(ai.run({ system: 's', tools: [], turns: [{ role: 'user', text: 'hi' }], maxSteps: 1, runTool: async () => ({}) }),
    error => error instanceof ProviderError && error.retryable && /request failed after 0 s limit/.test(error.message));
});

const fallback = load(path.join(fnDir, 'providers/fallback.ts'));
const fake = (model, behaviour) => ({ name: 'gemini', model, run: async () => {
  if (behaviour instanceof Error) throw behaviour;
  return { text: behaviour, inputTokens: 1, outputTokens: 1, toolCalls: 0 };
} });
const input = { system: 's', tools: [], turns: [{ role: 'user', text: 'hi' }], maxSteps: 1, runTool: async () => ({}) };

test('fallback: an overloaded model (503) hands the same question to the next model', async () => {
  const seen = [];
  const result = await fallback.runWithFallback([
    fake('gemini-3.8-flash', new ProviderError('Gemini 503: high demand', 503, true)),
    fake('gemini-3.6-flash', 'Dạ, size M ạ'),
  ], input, p => seen.push(p.model), 0);
  assert.equal(result.text, 'Dạ, size M ạ');
  assert.equal(result.model, 'gemini-3.6-flash');
  assert.deepEqual(seen, ['gemini-3.8-flash', 'gemini-3.6-flash'], 'tool side effects are reset before every attempt');
  assert.match(result.attempts[0], /gemini-3\.8-flash: Gemini 503/);
});

test('fallback: a non-retryable error stops at once; all models busy is reported as busy', async () => {
  let tried = 0;
  const bad = { name: 'gemini', model: 'a', run: async () => { tried++; throw new ProviderError('Gemini 400: API key not valid', 400, false); } };
  await assert.rejects(fallback.runWithFallback([bad, bad], input, () => {}, 0), /API key not valid/);
  assert.equal(tried, 1, 'an invalid key would fail on every model');

  const allBusy = fallback.runWithFallback([
    fake('a', new ProviderError('Gemini 503: high demand', 503, true)),
    fake('b', new ProviderError('Gemini 429: quota', 429, true)),
  ], input, () => {}, 0);
  await assert.rejects(allBusy, error => fallback.isBusy(error) && /a: Gemini 503.*\| b: Gemini 429/.test(error.message));
  await assert.rejects(fallback.runWithFallback([], input), /No model configured/);
});

test('products named in the answer get their card even when the model forgot show_products', () => {
  const seen = [{ id: 'tee', name: 'Áo thun cotton cổ tròn' }, { id: 'oxford', name: 'Áo sơ mi Oxford dài tay' },
    { id: 'jacket', name: 'Áo khoác gió chống nắng' }, { id: 'jean', name: 'Quần jean slim' }];
  const text = 'Bên mình có Áo thun cotton cổ tròn (149.000₫), áo sơ mi oxford (399.000₫) và Ao khoac gio chong nang nhé!';
  assert.deepEqual(tools.productsMentioned(text, seen), ['tee', 'oxford', 'jacket'], 'order of mention, accents/case ignored, short names ok');
  assert.deepEqual(tools.productsMentioned('Bạn thích mẫu nào?', seen), []);
  assert.deepEqual(tools.productsMentioned('áo thun và áo thun', [{ id: 'x', name: 'Áo thun' }]), [], 'names too short to be specific are ignored');
});

test('search and detail tools report the products they returned', async () => {
  const seen = [];
  await call('search_products', { query: 'ao' }, ctx({ seeProducts: list => seen.push(...list.map(p => p.id)) }));
  await call('get_product', { product_id: 'jean' }, ctx({ seeProducts: list => seen.push(...list.map(p => p.id)) }));
  assert.deepEqual(seen, ['tee', 'jean']);
});
