// Customer ↔ staff chat helpers (services/support.ts). Run: npm run test:support
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const root = path.join(__dirname, '..');

function load(rel) {
  const file = path.join(root, rel);
  const mod = new Module(file, module);
  mod.filename = file; mod.paths = module.paths;
  mod.require = name => require(name);
  const out = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }, fileName: file });
  mod._compile(out.outputText, file);
  return mod.exports;
}
const support = load('src/services/support.ts');
const at = (d, h, m) => new Date(2026, 10, d, h, m).toISOString();
const msg = (id, role, created_at, extra = {}) => ({ id, conversation_id: 'c', sender_id: role === 'customer' ? 'u1' : 's1', sender_role: role,
  sender_name: role === 'customer' ? 'Khách' : 'Lan · CN01', body: 'x', product_id: null, order_id: null, created_at, ...extra });

test('messages merge without duplicates (Realtime + send response), oldest first', () => {
  const a = msg('a', 'customer', at(16, 9, 0)), b = msg('b', 'staff', at(16, 9, 2));
  const merged = support.mergeMessages([b], [a, b, { ...b, body: 'updated' }]);
  assert.deepEqual(merged.map(m => m.id), ['a', 'b']);
  assert.equal(merged[1].body, 'updated', 'the later copy wins');
});

test('timeline: day separators, sides per viewer, and sender groups within 5 minutes', () => {
  const now = new Date(2026, 10, 16, 12, 0);
  const list = [msg('1', 'customer', at(15, 20, 0)), msg('2', 'customer', at(16, 9, 0)), msg('3', 'customer', at(16, 9, 3)),
    msg('4', 'staff', at(16, 9, 4)), msg('5', 'customer', at(16, 9, 20))];
  const items = support.chatTimeline(list, 'customer', now);
  assert.deepEqual(items.filter(i => i.type === 'day').map(i => i.label), ['Hôm qua', 'Hôm nay']);
  const m = Object.fromEntries(items.filter(i => i.type === 'message').map(i => [i.message.id, i]));
  assert.equal(m['2'].mine, true); assert.equal(m['4'].mine, false);
  assert.deepEqual([m['2'].first, m['2'].last, m['3'].first, m['3'].last], [true, false, false, true], '2 and 3 are one group');
  assert.equal(m['5'].first, true, 'more than 5 minutes later starts a new group');
  assert.equal(support.chatTimeline(list, 'staff', now).find(i => i.key === '4').mine, true, 'staff see their own replies on the right');
});

test('labels and normalisation', () => {
  const now = new Date(2026, 10, 16, 12, 0);
  assert.equal(support.dayLabel(at(16, 1, 0), now), 'Hôm nay');
  assert.equal(support.dayLabel(at(2, 1, 0), now), '02/11/2026');
  assert.equal(support.timeLabel(at(16, 9, 5)), '09:05');
  assert.equal(support.normalizeSupportBody('  chào shop  '), 'chào shop');
  assert.equal(support.normalizeSupportBody('x'.repeat(2100)).length, support.SUPPORT_MAX_LENGTH);
  assert.equal(support.inboxPreview('Dạ còn ạ', 'staff', 'staff'), 'Bạn: Dạ còn ạ');
  assert.equal(support.inboxPreview('Còn size XL?', 'customer', 'staff'), 'Còn size XL?');
  assert.equal(support.inboxPreview(null, null, 'staff'), 'Chưa có tin nhắn');
});
