const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const ts = require('typescript');

function load(relative, mocks = {}) {
  const file = path.join(__dirname, '../src', relative);
  const exports = {};
  const output = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function('require', 'exports', output)(name => {
    assert.ok(Object.hasOwn(mocks, name), 'Unexpected import: ' + name);
    return mocks[name];
  }, exports);
  return exports;
}
const { recommendProducts } = load('services/recommendations.ts');
const product = (id, category = 'Áo', audience = 'men') => ({
  id, name: id, category, audience, priceVnd: 100000, variants: [{ id: id + '-sku', productId: id }],
});
const catalog = {
  source: 'supabase', branches: [{ id: 'store' }],
  products: [product('tee'), product('jeans', 'Quần'), product('jacket', 'Áo khoác'),
    product('sold-out'), product('baby', 'Quần', 'baby'), product('closed-store')],
  stock: ['tee', 'jeans', 'jacket', 'baby'].map(id => ({ skuId: id + '-sku', branchId: 'store', quantity: 1 }))
    .concat([{ skuId: 'closed-store-sku', branchId: 'closed', quantity: 99 }]),
};
const rule = (antecedent_ids, consequent_ids, lift = 2, confidence = 0.5) =>
  ({ antecedent_ids, consequent_ids, lift, confidence });

test('recommendations: all antecedents must match; basket products, missing IDs and unavailable stock are excluded', () => {
  const rules = [rule(['tee', 'jeans'], ['jacket'], 10), rule(['tee'], ['tee', 'sold-out', 'unknown', 'closed-store', 'jeans'])];
  assert.deepEqual(recommendProducts(catalog, ['tee'], rules).products.map(p => p.id), ['jeans']);
  assert.deepEqual(recommendProducts(catalog, ['tee', 'jeans'], rules).products.map(p => p.id), ['jacket']);
});

test('recommendations: rank by lift then confidence, deduplicate and enforce limit', () => {
  const rules = [rule(['tee'], ['jacket'], 2, 0.3), rule(['tee'], ['jeans'], 2, 0.8), rule(['tee'], ['jeans'])];
  assert.deepEqual(recommendProducts(catalog, ['tee'], rules, 2).products.map(p => p.id), ['jeans', 'jacket']);
  assert.deepEqual(recommendProducts(catalog, ['tee'], rules, 1).products.map(p => p.id), ['jeans']);
  assert.deepEqual(recommendProducts(catalog, ['tee'], rules, 0).products, []);
});

test('recommendations: sparse history gets an honest, in-stock fallback for the same audience', () => {
  const result = recommendProducts(catalog, ['tee'], [rule(['tee'], ['jeans'], 1)]);
  assert.equal(result.source, 'fallback');
  assert.deepEqual(result.products.map(p => p.id).sort(), ['jacket', 'jeans']);
  assert.deepEqual(recommendProducts(catalog, ['unknown'], []).products, []);
  assert.deepEqual(recommendProducts(catalog, [], []).products, []);
});

test('recommendations API: uses containedBy for the whole basket, and skips an empty query', async () => {
  let requested = 0;
  const query = {
    select() { return this; },
    containedBy(column, ids) { assert.equal(column, 'antecedent_ids'); assert.deepEqual(ids, ['tee', 'jeans']); return this; },
    order() { return this; }, limit() { return Promise.resolve({ data: [rule(['tee', 'jeans'], ['jacket'])], error: null }); },
  };
  const api = load('api/catalogApi.ts', {
    './client': { db: () => ({ from: table => { assert.equal(table, 'association_rules'); requested++; return query; } }) },
    './errors': { unwrap: result => { if (result.error) throw result.error; return result.data; } },
  });
  assert.deepEqual(await api.getBasketRecommendations([]), []);
  assert.equal(requested, 0);
  const result = await api.getBasketRecommendations(['tee', 'jeans', 'tee']);
  assert.equal(result[0].consequent_ids[0], 'jacket');
  assert.equal(requested, 1);
});

test('Apriori trainer: Python algorithm, evaluation, pagination and publishing safeguards', () => {
  const runner = process.platform === 'win32' ? 'python' : 'python3';
  const result = spawnSync(runner, ['-m', 'unittest', 'discover', '-s', 'backend/apriori', '-p', 'test_*.py', '-v'], {
    cwd: path.join(__dirname, '../..'), encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stdout + result.stderr);
});
