// Unit tests for the pure GPS (services/location.ts) and notification (services/notifications.ts) rules.
// Run: npm run test:location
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
const location = load('src/services/location.ts');
const notifications = load('src/services/notifications.ts');
const checkout = load('src/services/checkout.ts');

// Store coordinates from 05_delivery_schema.sql
const CN01 = { id: 'cn01', name: 'CN01 Quận 1', latitude: 10.7743, longitude: 106.7036 };
const CN02 = { id: 'cn02', name: 'CN02 Quận 7', latitude: 10.7289, longitude: 106.7188 };
const CN03 = { id: 'cn03', name: 'CN03 Thủ Đức', latitude: 10.8504, longitude: 106.7621 };
const NO_COORDS = { id: 'x', name: 'Chưa có tọa độ' };
const branches = [CN03, NO_COORDS, CN02, CN01];
const benThanh = { lat: 10.7725, lng: 106.6980 };

test('distance matches _distance_km (haversine, 6371 km, 2 decimals)', () => {
  // reference values computed by the SQL formula of _distance_km in Postgres
  assert.equal(location.distanceKm(benThanh, CN01), 0.64);
  assert.equal(location.distanceKm({ lat: CN01.latitude, lng: CN01.longitude }, CN03), 10.6);
  assert.equal(location.distanceKm({ lat: 10.55, lng: 106.6 }, CN01), 27.39);
  assert.equal(location.distanceKm({ lat: 10.55, lng: 106.6 }, CN03), 37.81);
  assert.equal(location.distanceKm(null, CN01), null);
  assert.equal(location.distanceKm(benThanh, NO_COORDS), null);
});

test('distances read naturally in Vietnamese', () => {
  assert.equal(location.formatDistance(0.65), '650 m');
  assert.equal(location.formatDistance(0.001), '10 m');
  assert.equal(location.formatDistance(2.345), '2,3 km');
  assert.equal(location.formatDistance(12.6), '13 km');
});

test('stores are ranked nearest first; unknown coordinates go last; no location keeps the order', () => {
  assert.deepEqual(location.rankBranches(branches, benThanh).map(r => r.branch.id), ['cn01', 'cn02', 'cn03', 'x']);
  assert.deepEqual(location.rankBranches(branches, null).map(r => r.branch.id), branches.map(b => b.id));
});

test('delivery plan follows place_order: area by nearest store, then nearest store with stock', () => {
  const all = () => true;
  assert.deepEqual(location.planDelivery(branches, null, all), { kind: 'no-location' });
  const near = location.planDelivery(branches, benThanh, all);
  assert.equal(near.kind, 'ok'); assert.equal(near.branch.id, 'cn01');
  const skipEmpty = location.planDelivery(branches, benThanh, id => id !== 'cn01');
  assert.equal(skipEmpty.branch.id, 'cn02', 'the nearest store without stock is skipped');
  const hanoi = location.planDelivery(branches, { lat: 21.0278, lng: 105.8342 }, all);
  assert.equal(hanoi.kind, 'out-of-area'); assert.ok(hanoi.nearestKm > location.MAX_DELIVERY_KM);
  // Only CN03 has stock and it is > 30 km away while CN01 is close: no store may deliver.
  const southCoast = { lat: 10.55, lng: 106.6 };
  assert.ok(location.distanceKm(southCoast, CN01) <= 30 && location.distanceKm(southCoast, CN03) > 30);
  assert.deepEqual(location.planDelivery(branches, southCoast, id => id === 'cn03'), { kind: 'no-stock' });
});

test('reverse-geocoded address is short and has no repeated parts', () => {
  assert.equal(location.formatGeocodedAddress({ streetNumber: '12', street: 'Lê Lợi', district: 'Bến Nghé', subregion: 'Quận 1',
    city: 'Thành phố Hồ Chí Minh', region: 'Thành phố Hồ Chí Minh' }), '12 Lê Lợi, Bến Nghé, Quận 1, Thành phố Hồ Chí Minh');
  assert.equal(location.formatGeocodedAddress({ name: 'Chợ Bến Thành', subregion: 'Quận 1', region: 'Hồ Chí Minh', district: 'quận 1' }),
    'Chợ Bến Thành, quận 1, Hồ Chí Minh');
  assert.equal(location.formatGeocodedAddress(null), '');
});

test('the GPS point is part of the order signature (idempotency key changes with it)', () => {
  const lines = [{ skuId: 'a', quantity: 1 }];
  const base = { type: 'delivery', address: '12 Lê Lợi', lines };
  const without = checkout.orderSignature(base);
  const withGps = checkout.orderSignature({ ...base, coords: location.coordsKey(benThanh) });
  assert.notEqual(without, withGps);
  assert.equal(withGps, checkout.orderSignature({ ...base, coords: location.coordsKey({ lat: 10.772500001, lng: 106.698 }) }), 'sub-metre jitter keeps the key');
  assert.equal(checkout.orderSignature({ type: 'pickup', branchId: 'b1', lines, coords: 'x' }),
    checkout.orderSignature({ type: 'pickup', branchId: 'b1', lines }), 'pickup ignores coordinates');
});

const note = (id, created_at, read_at = null) => ({ id, user_id: 'u', order_id: 'o', kind: 'order_status', status: 'confirmed',
  title: 't', body: 'b', read_at, created_at });

test('notifications merge without duplicates, newest first, and keep a local read mark', () => {
  const a = note('a', '2026-11-16T01:00:00Z'), b = note('b', '2026-11-16T02:00:00Z', '2026-11-16T03:00:00Z');
  const merged = notifications.mergeNotifications([a, b], [note('c', '2026-11-16T04:00:00Z'), note('b', '2026-11-16T02:00:00Z')]);
  assert.deepEqual(merged.map(n => n.id), ['c', 'b', 'a']);
  assert.equal(merged[1].read_at, '2026-11-16T03:00:00Z', 'a late unread copy does not undo "mark as read"');
  const many = Array.from({ length: 70 }, (_, i) => note('n' + i, new Date(Date.UTC(2026, 10, 1, 0, i)).toISOString()));
  assert.equal(notifications.mergeNotifications([], many).length, notifications.MAX_NOTIFICATIONS);
});

test('relative time and icons', () => {
  const now = new Date(2026, 10, 16, 15, 0, 0);
  const at = (d, h, m) => new Date(2026, 10, d, h, m).toISOString();
  assert.equal(notifications.relativeTime(new Date(now.getTime() - 20000).toISOString(), now), 'Vừa xong');
  assert.equal(notifications.relativeTime(at(16, 14, 50), now), '10 phút trước');
  assert.equal(notifications.relativeTime(at(16, 9, 0), now), '6 giờ trước');
  assert.equal(notifications.relativeTime(at(15, 20, 5), now), 'Hôm qua 20:05');
  assert.equal(notifications.relativeTime(at(2, 8, 0), now), '02/11/2026');
  assert.equal(notifications.notificationLook('ready_for_pickup').icon, 'storefront-outline');
  assert.equal(notifications.notificationLook('delivery_failed').tone, 'danger');
  assert.equal(notifications.notificationLook(null).icon, 'notifications-outline');
});
