// Account screen rules (services/profile.ts). Run: npm run test:profile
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
  mod.require = name => {
    if (name.startsWith('.')) {
      const stem = path.resolve(path.dirname(file), name);
      const target = ['.ts', '.tsx', '.js'].map(ext => stem + ext).find(f => fs.existsSync(f));
      return target ? load(path.relative(root, target)) : require(stem);
    }
    return require(name);
  };
  const out = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }, fileName: file });
  mod._compile(out.outputText, file);
  return mod.exports;
}
const profile = load('src/services/profile.ts');
const stored = { full_name: 'Nguyễn Văn An', phone: '0912345678', gender: 'male', height_cm: 170, weight_kg: 62 };

test('the form starts from the stored profile and saves the same values unchanged', () => {
  const form = profile.profileToForm(stored);
  assert.deepEqual(form, { fullName: 'Nguyễn Văn An', phone: '0912345678', gender: 'male', height: '170', weight: '62' });
  const { patch } = profile.validateProfile(form);
  assert.deepEqual(patch, stored);
  assert.equal(profile.profileChanged(stored, patch), false);
  assert.equal(profile.profileChanged(stored, { ...patch, phone: '0987654321' }), true);
});

test('optional fields can be cleared; text is normalised like the database expects', () => {
  const { patch } = profile.validateProfile({ fullName: '  Trần   Thị  B ', phone: '0912 345.678', gender: null, height: '', weight: ' ' });
  assert.deepEqual(patch, { full_name: 'Trần Thị B', phone: '0912345678', gender: null, height_cm: null, weight_kg: null });
  assert.equal(profile.validateProfile({ ...profile.profileToForm(stored), phone: '+84912345678' }).patch.phone, '+84912345678');
});

test('invalid values are rejected with Vietnamese messages and no patch', () => {
  const { errors, patch } = profile.validateProfile({ fullName: 'A', phone: '12345', gender: 'female', height: '99', weight: '201' });
  assert.equal(patch, null);
  assert.match(errors.fullName, /ít nhất 2/);
  assert.match(errors.phone, /không hợp lệ|chưa hợp lệ/);
  assert.match(errors.height, /100 đến 250 cm/);
  assert.match(errors.weight, /30 đến 200 kg/);
  assert.match(profile.validateProfile({ ...profile.profileToForm(stored), height: '17.5' }).errors.height, /số nguyên/);
  assert.match(profile.validateProfile({ ...profile.profileToForm(stored), fullName: 'x'.repeat(81) }).errors.fullName, /tối đa 80/);
});

test('password: minimum length, maximum length and matching confirmation', () => {
  assert.match(profile.validatePassword('12345', '12345').password, /tối thiểu 6/);
  assert.match(profile.validatePassword('x'.repeat(73), 'x'.repeat(73)).password, /tối đa 72/);
  assert.match(profile.validatePassword('abc123', 'abc124').confirm, /không khớp/);
  assert.deepEqual(profile.validatePassword('abc123', 'abc123'), {});
});

test('profile hint lists only what is missing', () => {
  assert.deepEqual(profile.missingProfileFields(stored), []);
  assert.deepEqual(profile.missingProfileFields({ phone: null, height_cm: 170, weight_kg: null }), ['số điện thoại', 'số đo']);
  assert.deepEqual(profile.missingProfileFields(null), []);
});

test('order shortcuts count orders by stage and open the right filter', () => {
  const list = profile.orderShortcuts(['pending', 'pending', 'confirmed', 'ready_for_pickup', 'shipping', 'completed', 'delivered', 'cancelled']);
  assert.deepEqual(list.map(item => [item.key, item.count, item.filter]),
    [['pending', 2, 'active'], ['preparing', 1, 'active'], ['receiving', 2, 'active'], ['done', 2, 'done']]);
});

test('avatar letter is the given name (last word)', () => {
  assert.equal(profile.initials('Nguyễn Văn an'), 'A');
  assert.equal(profile.initials('admin'), 'A');
  assert.equal(profile.initials('   '), '?');
});
