// End-to-end database test: runs EVERY migration (01 → 21) on PGlite with small Supabase stubs,
// then exercises the order flow the app uses. Run: npm run test:checkout
const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

const migrations = path.join(__dirname, '../../database/migrations');
const files = fs.readdirSync(migrations).filter(name => /^\d\d_.*\.sql$/.test(name)).sort();
const U = n => '00000000-0000-0000-0000-' + String(n).padStart(12, '0');
const CUSTOMER = U(1), OTHER = U(2), MANAGER_CN01 = U(3), MANAGER_CN02 = U(4), NO_PROFILE = U(5);
const db = new PGlite();

function supabaseCompatible(sql) {
  return sql
    .replace(/create extension if not exists vector with schema extensions;/i, '')
    .replace(/extensions\.vector\(1536\)/g, 'text')
    .replace(/create extension if not exists pg_cron;/i, '');
}
const rows = async (sql, params) => (await db.query(sql, params)).rows;
/** Runs one statement as a signed-in user (or anon) under RLS, like PostgREST does. */
async function as(uid, sql, params) {
  await db.exec(`set role ${uid ? 'authenticated' : 'anon'}`);
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid ?? '']);
  try { return (await db.query(sql, params)).rows; }
  finally { await db.exec('reset role'); await db.query("select set_config('request.jwt.claim.sub', '', false)"); }
}
const variant = async sku => (await rows('select id from public.product_variants where sku = $1', [sku]))[0].id;
const branch = async code => (await rows('select id from public.branches where code = $1', [code]))[0].id;
const stock = async (code, sku) => (await rows(`select i.quantity, i.reserved_quantity from public.inventory i
  join public.branches b on b.id = i.branch_id join public.product_variants v on v.id = i.variant_id
  where b.code = $1 and v.sku = $2`, [code, sku]))[0];
const items = list => JSON.stringify(list.map(([variant_id, quantity]) => ({ variant_id, quantity })));
function order(fn, uid, { lines, type = 'pickup', key, branchId = null, address = null, voucher = null }) {
  return as(uid, `select * from public.${fn}(p_items => $1::jsonb, p_fulfillment_type => $2, p_customer_name => 'Khách Test',
    p_customer_phone => '0912345678', p_idempotency_key => $3::uuid, p_branch_id => $4::uuid,
    p_delivery_address => $5, p_voucher_code => $6)`, [items(lines), type, key, branchId, address, voucher]);
}

before(async () => {
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema extensions; create schema auth; create schema storage; create schema cron;
    grant usage on schema public, auth to anon, authenticated, service_role;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant execute on function auth.uid() to anon, authenticated;
    create table storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text);
    create table cron.job (jobname text primary key, schedule text, command text);
    create function cron.schedule(n text, s text, c text) returns bigint language sql as $$
      insert into cron.job values (n, s, c) on conflict (jobname) do update set command = excluded.command returning 1::bigint $$;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
    alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  `);
  for (const file of files) await db.exec(supabaseCompatible(fs.readFileSync(path.join(migrations, file), 'utf8')));
  await db.exec(`
    insert into auth.users (id, email, raw_user_meta_data) values
      ('${CUSTOMER}', 'khach@test.com', '{"full_name":"Khách"}'), ('${OTHER}', 'other@test.com', '{}'),
      ('${MANAGER_CN01}', 'm1@test.com', '{}'), ('${MANAGER_CN02}', 'm2@test.com', '{}'), ('${NO_PROFILE}', 'np@test.com', '{}');
    update public.profiles set role = 'manager', branch_id = (select id from public.branches where code = 'CN01') where id = '${MANAGER_CN01}';
    update public.profiles set role = 'manager', branch_id = (select id from public.branches where code = 'CN02') where id = '${MANAGER_CN02}';
    delete from public.profiles where id = '${NO_PROFILE}';
  `);
});
after(async () => { await db.close(); });

test('all migrations apply in file order and 09 can be re-run', async () => {
  assert.ok(files.includes('09_fix_checkout_flow.sql'));
  await db.exec(supabaseCompatible(fs.readFileSync(path.join(migrations, '09_fix_checkout_flow.sql'), 'utf8')));
  await db.exec(supabaseCompatible(fs.readFileSync(path.join(migrations, '18_admin_workspace.sql'), 'utf8')));
  await db.exec(supabaseCompatible(fs.readFileSync(path.join(migrations, '19_admin_products.sql'), 'utf8')));
  await db.exec(supabaseCompatible(fs.readFileSync(path.join(migrations, '20_branch_inventory.sql'), 'utf8')));
  await db.exec(supabaseCompatible(fs.readFileSync(path.join(migrations, '21_order_processing.sql'), 'utf8')));
  await db.exec(supabaseCompatible(fs.readFileSync(path.join(migrations, '22_stock_receipts.sql'), 'utf8')));
  const names = (await rows(`select proname from pg_proc where proname in ('place_cart_order', 'place_buy_now_order')`)).map(r => r.proname);
  assert.deepEqual(names, ['place_cart_order']);
});

test('the idempotency key must be a UUID (the old "idemp-..." key always failed)', async () => {
  const tee = await variant('AT001-BLACK-M');
  await assert.rejects(order('place_order', CUSTOMER, { lines: [[tee, 1]], key: 'idemp-1731400000000-abc', branchId: await branch('CN01') }),
    /invalid input syntax for type uuid/);
});

test('cart order reserves stock, removes only the ordered rows and a retry returns the same order', async () => {
  const tee = await variant('AT001-BLACK-M'), shirt = await variant('SM001-BLUE-M'), cn01 = await branch('CN01');
  const before = await stock('CN01', 'AT001-BLACK-M');
  await as(CUSTOMER, 'select public.add_to_cart($1::uuid, 2)', [tee]);
  await as(CUSTOMER, 'select public.add_to_cart($1::uuid, 1)', [shirt]);
  const [created] = await order('place_cart_order', CUSTOMER, { lines: [[tee, 2]], key: U(100), branchId: cn01 });
  assert.equal(created.is_duplicate, false);
  assert.equal(created.subtotal_amount, 2 * 149000);
  assert.equal((await stock('CN01', 'AT001-BLACK-M')).reserved_quantity, before.reserved_quantity + 2);
  const cart = await as(CUSTOMER, 'select variant_id, quantity from public.cart_items');
  assert.deepEqual(cart.map(r => r.variant_id), [shirt]);

  await as(CUSTOMER, 'select public.add_to_cart($1::uuid, 1)', [tee]);
  const [again] = await order('place_cart_order', CUSTOMER, { lines: [[tee, 2]], key: U(100), branchId: cn01 });
  assert.equal(again.is_duplicate, true);
  assert.equal(again.order_id, created.order_id);
  assert.equal((await as(CUSTOMER, 'select count(*)::int as n from public.cart_items'))[0].n, 2, 'a replay must not delete re-added rows');
});

test('buy now uses place_order: keeps the cart, supports delivery fees and validates vouchers on the server', async () => {
  const tee = await variant('AT001-BLACK-M');
  const cartBefore = await as(CUSTOMER, 'select variant_id, quantity from public.cart_items order by variant_id');
  const [delivery] = await order('place_order', CUSTOMER, { lines: [[tee, 1]], type: 'delivery', key: U(200), address: '1 Lê Lợi, Quận 1' });
  assert.equal(delivery.shipping_fee, 30000);
  assert.equal(delivery.total_amount, 149000 + 30000);
  const [discounted] = await order('place_order', CUSTOMER, { lines: [[tee, 4]], type: 'delivery', key: U(201), address: '1 Lê Lợi', voucher: 'cloud10' });
  assert.equal(discounted.discount_amount, Math.round(4 * 149000 * 0.1));
  assert.equal(discounted.shipping_fee, 0, 'free shipping when goods after discount exceed 500.000 ₫');
  await assert.rejects(order('place_order', CUSTOMER, { lines: [[tee, 1]], key: U(202), branchId: await branch('CN01'), voucher: 'FREESHIP' }), /INVALID_VOUCHER/);
  // 16: the old brand code is switched off for new orders
  await assert.rejects(order('place_order', CUSTOMER, { lines: [[tee, 1]], key: U(203), branchId: await branch('CN01'), voucher: 'UNIQLO10' }), /INVALID_VOUCHER/);
  assert.deepEqual(await as(CUSTOMER, 'select variant_id, quantity from public.cart_items order by variant_id'), cartBefore);
});

test('out-of-stock pickup is rejected with the SKU detail and reserves nothing', async () => {
  const before = await stock('CN01', 'SM001-BLUE-L');
  await assert.rejects(order('place_order', CUSTOMER, { lines: [[await variant('SM001-BLUE-L'), 1]], key: U(300), branchId: await branch('CN01') }),
    /OUT_OF_STOCK: SM001-BLUE-L \(cần 1, còn 0\)/);
  assert.deepEqual(await stock('CN01', 'SM001-BLUE-L'), before);
});

test('customers cancel their own pending order; outsiders see ORDER_NOT_FOUND', async () => {
  const [placed] = await order('place_order', CUSTOMER, { lines: [[await variant('QK001-BEIGE-30'), 1]], key: U(400), branchId: await branch('CN02') });
  const reserved = (await stock('CN02', 'QK001-BEIGE-30')).reserved_quantity;
  await assert.rejects(as(OTHER, "select public.update_order_status($1::uuid, 'cancelled')", [placed.order_id]), /ORDER_NOT_FOUND/);
  await assert.rejects(as(MANAGER_CN01, "select public.update_order_status($1::uuid, 'confirmed')", [placed.order_id]), /ORDER_NOT_FOUND/);
  const [cancelled] = await as(CUSTOMER, "select status from public.update_order_status($1::uuid, 'cancelled', 'Đổi ý')", [placed.order_id]);
  assert.equal(cancelled.status, 'cancelled');
  assert.equal((await stock('CN02', 'QK001-BEIGE-30')).reserved_quantity, reserved - 1);
  await assert.rejects(as(CUSTOMER, "select public.update_order_status($1::uuid, 'cancelled')", [placed.order_id]), /INVALID_TRANSITION/);
});

test('delivered orders count as best sellers', async () => {
  const [placed] = await order('place_order', CUSTOMER, { lines: [[await variant('AK001-NAVY-L'), 3]], type: 'delivery', key: U(500), address: '9 Nguyễn Huệ' });
  assert.equal(placed.branch_id, await branch('CN01'), 'without coordinates the first store (by code) that has stock delivers');
  const manager = MANAGER_CN01;
  for (const status of ['confirmed', 'shipping', 'delivered']) await as(manager, 'select public.update_order_status($1::uuid, $2)', [placed.order_id, status]);
  const sellers = await as(null, 'select * from public.get_home_best_sellers()');
  const productId = (await rows("select id from public.products where code = 'AK001'"))[0].id;
  assert.equal(Number(sellers.find(row => row.product_id === productId)?.units_sold), 3);
});

test('restock is refused for an account without a profile', async () => {
  await assert.rejects(as(NO_PROFILE, 'select public.restock($1::uuid, $2::uuid, 5)', [await branch('CN01'), await variant('AT001-BLACK-M')]), /FORBIDDEN/);
});

test('anonymous visitors only see active collections and active products in them', async () => {
  await db.exec(`update public.collections set is_active = false where slug = 'smart-casual'`);
  const visible = await as(null, `select c.slug from public.collection_products cp join public.collections c on c.id = cp.collection_id`);
  assert.ok(visible.length > 0);
  assert.ok(visible.every(row => row.slug !== 'smart-casual'));
});

test('anonymous visitors cannot place orders', async () => {
  await assert.rejects(order('place_cart_order', null, { lines: [[await variant('AT001-BLACK-M'), 1]], key: U(600), branchId: await branch('CN01') }),
    /permission denied/);
});

// ---------------------------------------------------------------------------------------------
// 10_notifications: every status change of an order notifies its owner
// ---------------------------------------------------------------------------------------------
const notes = (uid, orderId) => as(uid, `select status, title, body, read_at from public.notifications
  where order_id = $1::uuid order by created_at, status`, [orderId]);

test('placing and processing a pickup order notifies only its owner, in order', async () => {
  const [placed] = await order('place_order', CUSTOMER, { lines: [[await variant('AT001-BLACK-M'), 1]], key: U(700), branchId: await branch('CN01') });
  for (const status of ['confirmed', 'ready_for_pickup']) await as(MANAGER_CN01, 'select public.update_order_status($1::uuid, $2)', [placed.order_id, status]);
  const list = await notes(CUSTOMER, placed.order_id);
  assert.deepEqual(list.map(n => n.status), ['pending', 'confirmed', 'ready_for_pickup']);
  assert.ok(list.every(n => n.body.includes(placed.order_code) && n.read_at === null));
  assert.match(list[2].body, /trước ngày \d\d\/\d\d\/\d{4}/, 'ready_for_pickup tells the pickup deadline');
  assert.deepEqual(await notes(OTHER, placed.order_id), [], 'other customers never see it');
  assert.deepEqual(await notes(MANAGER_CN01, placed.order_id), [], 'managers do not get customer notifications');
});

test('a customer cancelling their own order is not notified again; a store cancel is', async () => {
  const tee = await variant('AT001-BLACK-M'), cn01 = await branch('CN01');
  const [own] = await order('place_order', CUSTOMER, { lines: [[tee, 1]], key: U(701), branchId: cn01 });
  await as(CUSTOMER, "select public.update_order_status($1::uuid, 'cancelled')", [own.order_id]);
  assert.deepEqual((await notes(CUSTOMER, own.order_id)).map(n => n.status), ['pending']);

  const [byStore] = await order('place_order', CUSTOMER, { lines: [[tee, 1]], key: U(702), branchId: cn01 });
  await as(MANAGER_CN01, "select public.update_order_status($1::uuid, 'cancelled', 'Hết hàng')", [byStore.order_id]);
  assert.deepEqual((await notes(CUSTOMER, byStore.order_id)).map(n => n.status), ['pending', 'cancelled']);
});

test('delivery orders get shipping / delivered notifications', async () => {
  const [placed] = await order('place_order', CUSTOMER, { lines: [[await variant('AT001-BLACK-M'), 1]], type: 'delivery', key: U(703), address: '1 Lê Lợi, Quận 1' });
  const manager = (await rows('select code from public.branches where id = $1', [placed.branch_id]))[0].code === 'CN01' ? MANAGER_CN01 : MANAGER_CN02;
  for (const status of ['confirmed', 'shipping', 'delivered']) await as(manager, 'select public.update_order_status($1::uuid, $2)', [placed.order_id, status]);
  const list = await notes(CUSTOMER, placed.order_id);
  assert.deepEqual(list.map(n => n.status), ['pending', 'confirmed', 'shipping', 'delivered']);
  assert.match(list[2].body, /0912345678/, 'shipping says which phone the shipper calls');
});

test('notifications are read-only for customers and marked read only through the function', async () => {
  const [placed] = await order('place_order', CUSTOMER, { lines: [[await variant('AT001-BLACK-M'), 1]], key: U(704), branchId: await branch('CN01') });
  await assert.rejects(as(CUSTOMER, `insert into public.notifications (user_id, title, body) values ($1::uuid, 'x', 'y')`, [CUSTOMER]), /permission denied/);
  await assert.rejects(as(CUSTOMER, 'update public.notifications set read_at = now()'), /permission denied/);
  await assert.rejects(as(null, 'select public.mark_notifications_read()'), /permission denied/);

  const [mine] = await as(CUSTOMER, 'select id from public.notifications where order_id = $1::uuid', [placed.order_id]);
  assert.equal((await as(OTHER, 'select public.mark_notifications_read($1::uuid[]) as n', [[mine.id]]))[0].n, 0, 'cannot mark someone else\'s');
  assert.equal((await as(CUSTOMER, 'select public.mark_notifications_read($1::uuid[]) as n', [[mine.id]]))[0].n, 1);
  assert.ok((await notes(CUSTOMER, placed.order_id))[0].read_at);

  const unread = (await as(CUSTOMER, 'select count(*)::int as n from public.notifications where read_at is null'))[0].n;
  assert.ok(unread > 0);
  assert.equal((await as(CUSTOMER, 'select public.mark_notifications_read() as n'))[0].n, unread, 'null marks everything');
  assert.equal((await as(CUSTOMER, 'select count(*)::int as n from public.notifications where read_at is null'))[0].n, 0);
});

test('10 can be re-run without duplicating notifications', async () => {
  const before = (await rows('select count(*)::int as n from public.notifications'))[0].n;
  await db.exec(supabaseCompatible(fs.readFileSync(path.join(migrations, '10_notifications.sql'), 'utf8')));
  assert.equal((await rows('select count(*)::int as n from public.notifications'))[0].n, before);
});

// ---------------------------------------------------------------------------------------------
// Account screen: the exact columns "Sửa hồ sơ" sends (04_rls.sql column grants)
// ---------------------------------------------------------------------------------------------
test('customers edit their own name, phone, gender and measurements, but never role or branch', async () => {
  const [row] = await as(CUSTOMER, `update public.profiles set full_name = 'Khách Mới', phone = '0987654321', gender = 'female',
    height_cm = 160, weight_kg = 50 where id = $1::uuid returning full_name, phone, gender, height_cm, weight_kg`, [CUSTOMER]);
  assert.deepEqual(row, { full_name: 'Khách Mới', phone: '0987654321', gender: 'female', height_cm: 160, weight_kg: 50 });
  const cleared = await as(CUSTOMER, `update public.profiles set phone = null, gender = null, height_cm = null, weight_kg = null
    where id = $1::uuid returning phone`, [CUSTOMER]);
  assert.equal(cleared[0].phone, null);
  await assert.rejects(as(CUSTOMER, `update public.profiles set role = 'admin' where id = $1::uuid`, [CUSTOMER]), /permission denied/);
  await assert.rejects(as(CUSTOMER, `update public.profiles set height_cm = 99 where id = $1::uuid`, [CUSTOMER]), /height_cm/);
  const other = await as(CUSTOMER, `update public.profiles set full_name = 'x' where id = $1::uuid returning id`, [OTHER]);
  assert.deepEqual(other, [], 'RLS: another customer\'s profile is untouched');
});

// ---------------------------------------------------------------------------------------------
// 11_support_chat: customers chat with store staff
// ---------------------------------------------------------------------------------------------
const ADMIN = U(6);
test('support chat: setup an admin account', async () => {
  await db.exec(`insert into auth.users (id, email) values ('${ADMIN}', 'admin@test.com');
    update public.profiles set role = 'admin', branch_id = null where id = '${ADMIN}';`);
});

test('a customer opens one conversation; general questions reach every manager and the admin, not other customers', async () => {
  const [conv] = await as(CUSTOMER, 'select * from public.open_support_conversation()');
  const [again] = await as(CUSTOMER, 'select * from public.open_support_conversation()');
  assert.equal(again.id, conv.id, 'the open conversation is reused');
  assert.equal(conv.branch_id, null);
  assert.equal(conv.customer_name, 'Khách Mới');
  const [msg] = await as(CUSTOMER, `select * from public.send_support_message($1::uuid, '  Áo thun có size XL không?  ')`, [conv.id]);
  assert.equal(msg.body, 'Áo thun có size XL không?');
  assert.equal(msg.sender_role, 'customer');
  for (const staff of [MANAGER_CN01, MANAGER_CN02, ADMIN]) {
    const seen = await as(staff, 'select id, staff_unread from public.support_conversations where id = $1::uuid', [conv.id]);
    // file 13: the AI answers first, so the question is visible to staff but does not ping them
    assert.equal(seen[0]?.staff_unread, 0, 'staff ' + staff + ' sees the general question without an unread ping');
    assert.equal((await as(staff, 'select count(*)::int n from public.support_messages where conversation_id = $1::uuid', [conv.id]))[0].n, 1);
  }
  assert.deepEqual(await as(OTHER, 'select id from public.support_conversations'), []);
  assert.deepEqual(await as(OTHER, 'select id from public.support_messages'), []);
  await assert.rejects(as(OTHER, `select public.send_support_message($1::uuid, 'hi')`, [conv.id]), /CONVERSATION_NOT_FOUND/);
  await assert.rejects(as(null, 'select public.open_support_conversation()'), /permission denied/);
});

test('staff reply: customer unread + notification; reading clears both; staff unread resets', async () => {
  const [conv] = await as(CUSTOMER, 'select * from public.open_support_conversation()');
  const [reply] = await as(MANAGER_CN01, `select * from public.send_support_message($1::uuid, 'Dạ còn size XL ạ')`, [conv.id]);
  assert.equal(reply.sender_role, 'staff');
  assert.match(reply.sender_name, /CN01|Quận 1|·/);
  const [after] = await as(CUSTOMER, 'select customer_unread, staff_unread, assigned_staff_id, last_sender_role from public.support_conversations where id = $1::uuid', [conv.id]);
  assert.deepEqual(after, { customer_unread: 1, staff_unread: 0, assigned_staff_id: MANAGER_CN01, last_sender_role: 'staff' });
  const [note] = await as(CUSTOMER, `select kind, title, body, read_at from public.notifications where support_conversation_id = $1::uuid`, [conv.id]);
  assert.equal(note.kind, 'support_message');
  assert.match(note.body, /Dạ còn size XL ạ/);
  await as(CUSTOMER, 'select public.mark_support_read($1::uuid)', [conv.id]);
  assert.equal((await as(CUSTOMER, 'select customer_unread from public.support_conversations where id = $1::uuid', [conv.id]))[0].customer_unread, 0);
  assert.ok((await as(CUSTOMER, 'select read_at from public.notifications where support_conversation_id = $1::uuid', [conv.id]))[0].read_at);
  await assert.rejects(as(CUSTOMER, `insert into public.support_messages (conversation_id, sender_role, sender_name, body) values ($1::uuid, 'staff', 'x', 'fake')`, [conv.id]), /permission denied/);
  await assert.rejects(as(CUSTOMER, `select public.send_support_message($1::uuid, '   ')`, [conv.id]), /INVALID_REQUEST/);
});

test('asking about an order routes the conversation to that store only', async () => {
  const [placed] = await order('place_order', CUSTOMER, { lines: [[await variant('AT001-BLACK-M'), 1]], key: U(800), branchId: await branch('CN02') });
  const [conv] = await as(CUSTOMER, 'select * from public.open_support_conversation($1::uuid)', [placed.order_id]);
  assert.equal(conv.branch_id, await branch('CN02'));
  await as(CUSTOMER, `select public.send_support_message($1::uuid, 'Đơn này khi nào có?', null, $2::uuid)`, [conv.id, placed.order_id]);
  assert.equal((await as(MANAGER_CN02, 'select count(*)::int n from public.support_conversations where id = $1::uuid', [conv.id]))[0].n, 1);
  assert.equal((await as(MANAGER_CN01, 'select count(*)::int n from public.support_conversations where id = $1::uuid', [conv.id]))[0].n, 0, 'other store cannot see it');
  await assert.rejects(as(MANAGER_CN01, `select public.send_support_message($1::uuid, 'x')`, [conv.id]), /CONVERSATION_NOT_FOUND/);
  await assert.rejects(as(OTHER, 'select public.open_support_conversation($1::uuid)', [placed.order_id]), /ORDER_NOT_FOUND/);
});

test('closing ends the conversation; the next question starts a new one', async () => {
  const [conv] = await as(CUSTOMER, 'select * from public.open_support_conversation()');
  const [closed] = await as(MANAGER_CN02, 'select * from public.close_support_conversation($1::uuid)', [conv.id]);
  assert.equal(closed.status, 'closed');
  await assert.rejects(as(CUSTOMER, `select public.send_support_message($1::uuid, 'còn đó không?')`, [conv.id]), /CONVERSATION_CLOSED/);
  const [fresh] = await as(CUSTOMER, 'select * from public.open_support_conversation()');
  assert.notEqual(fresh.id, conv.id);
  assert.equal(fresh.status, 'open');
});

test('11 can be re-run (then the later files are re-applied, as on Supabase)', async () => {
  await db.exec(supabaseCompatible(fs.readFileSync(path.join(migrations, '11_support_chat.sql'), 'utf8')));
  // 13 replaces send_support_message from 11: re-running an old file requires re-running every file after it
  for (const later of files.filter(name => name > '11_support_chat.sql')) await db.exec(supabaseCompatible(fs.readFileSync(path.join(migrations, later), 'utf8')));
  assert.equal((await rows("select count(*)::int n from public.support_conversations where status = 'open'"))[0].n, 1);
});

// ---------------------------------------------------------------------------------------------
// 12_product_reviews: customers review products they received
// ---------------------------------------------------------------------------------------------
const productId = async code => (await rows('select id from public.products where code = $1', [code]))[0].id;

test('only received products can be reviewed; resubmitting edits the same review', async () => {
  const jacket = await productId('AK001');   // delivered to CUSTOMER in "delivered orders count as best sellers"
  const shirt = await productId('SM001');    // never delivered to CUSTOMER
  const reviewable = await as(CUSTOMER, 'select product_id, variant_label, review_id from public.get_my_reviewable_items()');
  assert.ok(reviewable.some(r => r.product_id === jacket && r.variant_label === 'Xanh navy · L' && r.review_id === null));
  await assert.rejects(as(CUSTOMER, 'select public.submit_product_review($1::uuid, 5)', [shirt]), /NOT_PURCHASED/);
  await assert.rejects(as(OTHER, 'select public.submit_product_review($1::uuid, 5)', [jacket]), /NOT_PURCHASED/);
  await assert.rejects(as(CUSTOMER, 'select public.submit_product_review($1::uuid, 6)', [jacket]), /INVALID_REQUEST/);

  const [first] = await as(CUSTOMER, `select * from public.submit_product_review($1::uuid, 4, '  Áo ấm, đúng size  ', array['Đúng size', 'Đúng size', ' Vải đẹp '])`, [jacket]);
  assert.equal(first.content, 'Áo ấm, đúng size');
  assert.deepEqual([...first.tags].sort(), ['Vải đẹp', 'Đúng size'].sort());
  assert.equal(first.variant_label, 'Xanh navy · L');
  assert.equal(first.reviewer_name, 'Khách Mới');
  const [edited] = await as(CUSTOMER, `select * from public.submit_product_review($1::uuid, 5, 'Rất thích')`, [jacket]);
  assert.equal(edited.id, first.id, 'one review per customer and product');
  assert.equal(edited.rating, 5);
  assert.ok(edited.updated_at);
  assert.equal((await as(CUSTOMER, 'select review_id from public.get_my_reviewable_items() where product_id = $1::uuid', [jacket]))[0].review_id, first.id);
});

test('everyone reads reviews and the summary; customers cannot write directly; admin hides', async () => {
  const jacket = await productId('AK001');
  const [summary] = await as(null, 'select * from public.product_rating_summary where product_id = $1::uuid', [jacket]);
  assert.equal(summary.review_count, 1);
  assert.equal(Number(summary.rating_avg), 5);
  assert.equal(summary.star_5, 1);
  assert.equal(summary.with_content, 1);
  assert.equal((await as(null, 'select rating_count from public.v_product_catalog where id = $1::uuid', [jacket]))[0].rating_count, 1);
  await assert.rejects(as(CUSTOMER, `insert into public.product_reviews (product_id, user_id, reviewer_name, rating) values ($1::uuid, $2::uuid, 'x', 5)`, [jacket, CUSTOMER]),
    /row-level security|permission denied/);

  const [review] = await as(null, 'select id from public.product_reviews where product_id = $1::uuid and user_id is not null', [jacket]);
  await assert.rejects(as(CUSTOMER, 'select public.set_review_hidden($1::uuid, true)', [review.id]), /FORBIDDEN/);
  await as(ADMIN, 'select public.set_review_hidden($1::uuid, true)', [review.id]);
  assert.deepEqual(await as(null, 'select id from public.product_reviews where id = $1::uuid', [review.id]), [], 'hidden from the public');
  assert.equal((await as(CUSTOMER, 'select count(*)::int n from public.product_reviews where id = $1::uuid', [review.id]))[0].n, 1, 'the author still sees it');
  assert.deepEqual(await as(null, 'select * from public.product_rating_summary where product_id = $1::uuid', [jacket]), []);
  await as(ADMIN, 'select public.set_review_hidden($1::uuid, false)', [review.id]);

  await as(CUSTOMER, 'select public.delete_my_review($1::uuid)', [jacket]);
  assert.equal((await rows('select count(*)::int n from public.product_reviews where id = $1::uuid', [review.id]))[0].n, 0);
});

test('12 can be re-run', async () => {
  await db.exec(supabaseCompatible(fs.readFileSync(path.join(migrations, '12_product_reviews.sql'), 'utf8')));
  assert.equal((await rows("select count(*)::int n from pg_policies where tablename = 'product_reviews'"))[0].n, 2);
});

// ---------------------------------------------------------------------------------------------
// 13_ai_assistant: the AI answers first; staff are only pinged after a handoff
// ---------------------------------------------------------------------------------------------
/** Runs SQL as the Edge Function does (service_role key: no auth.uid()). */
async function asService(sql, params) {
  await db.exec(`set role service_role`);
  await db.query("select set_config('request.jwt.claim.role', 'service_role', false)");
  try { return (await db.query(sql, params)).rows; }
  finally { await db.exec('reset role'); await db.query("select set_config('request.jwt.claim.role', '', false)"); }
}
const convRow = (uid, id) => as(uid, 'select handled_by, staff_unread, customer_unread, last_sender_role, handoff_reason from public.support_conversations where id = $1::uuid', [id]);

test('ai assistant: stub auth.role() like Supabase', async () => {
  await db.exec(`create or replace function auth.role() returns text language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.role', true), '') $$;
    grant execute on function auth.role() to anon, authenticated, service_role;`);
});

test('new conversations are handled by the AI; customer messages do not ping staff', async () => {
  const [conv] = await as(OTHER, 'select * from public.open_support_conversation()');
  assert.equal(conv.handled_by, 'ai');
  await as(OTHER, `select public.send_support_message($1::uuid, 'Áo thun có size L không?')`, [conv.id]);
  assert.deepEqual((await convRow(OTHER, conv.id))[0], { handled_by: 'ai', staff_unread: 0, customer_unread: 0, last_sender_role: 'customer', handoff_reason: null });

  const [reply] = await asService(`select * from public.post_assistant_message($1::uuid, 'Dạ còn size L ạ', $2::uuid)`, [conv.id, await productId('AT001')]);
  assert.equal(reply.sender_role, 'assistant');
  assert.equal(reply.sender_name, 'Trợ lý AI');
  const after = (await convRow(OTHER, conv.id))[0];
  assert.equal(after.customer_unread, 1);
  assert.equal(after.last_sender_role, 'assistant');
  await assert.rejects(as(OTHER, `select public.post_assistant_message($1::uuid, 'giả mạo AI')`, [conv.id]), /permission denied/);
});

test('handoff: customer button or AI moves the chat to staff once, with a message', async () => {
  const [conv] = await as(OTHER, 'select * from public.open_support_conversation()');
  await assert.rejects(as(CUSTOMER, 'select public.handoff_to_staff($1::uuid)', [conv.id]), /CONVERSATION_NOT_FOUND/);
  const [moved] = await as(OTHER, `select * from public.handoff_to_staff($1::uuid, 'customer_request')`, [conv.id]);
  assert.equal(moved.handled_by, 'staff');
  assert.equal(moved.staff_unread, 1, 'shows as waiting in the staff inbox');
  const msgs = await as(OTHER, `select sender_role, body from public.support_messages where conversation_id = $1::uuid order by created_at`, [conv.id]);
  assert.match(msgs[msgs.length - 1].body, /nhân viên cửa hàng/);
  await as(OTHER, `select public.handoff_to_staff($1::uuid)`, [conv.id]);
  assert.equal((await as(OTHER, `select count(*)::int n from public.support_messages where conversation_id = $1::uuid and sender_role = 'assistant'`, [conv.id]))[0].n,
    msgs.filter(m => m.sender_role === 'assistant').length, 'a second handoff adds no message');
  await as(OTHER, `select public.send_support_message($1::uuid, 'Alo shop')`, [conv.id]);
  assert.equal((await convRow(OTHER, conv.id))[0].staff_unread, 2, 'after the handoff customer messages ping staff again');
});

test('the Edge Function can hand off (busy / error), and a staff reply takes over an AI chat', async () => {
  const [mine] = await as(CUSTOMER, 'select * from public.open_support_conversation()');
  const [busy] = await asService(`select * from public.handoff_to_staff($1::uuid, 'ai_busy')`, [mine.id]);
  assert.equal(busy.handoff_reason, 'ai_busy');
  await as(ADMIN, 'select public.close_support_conversation($1::uuid)', [mine.id]);

  const [fresh] = await as(CUSTOMER, 'select * from public.open_support_conversation()');
  assert.equal(fresh.handled_by, 'ai');
  await as(MANAGER_CN01, `select public.send_support_message($1::uuid, 'Chào bạn, mình là nhân viên')`, [fresh.id]);
  const row = (await convRow(CUSTOMER, fresh.id))[0];
  assert.equal(row.handled_by, 'staff');
  assert.equal(row.handoff_reason, 'staff_took_over');
});

test('ai_usage is readable by admins only and written by the service role', async () => {
  await asService(`insert into public.ai_usage (user_id, provider, model, input_tokens, output_tokens) values ($1::uuid, 'gemini', 'gemini-3.8-flash', 1200, 80)`, [CUSTOMER]);
  assert.deepEqual(await as(CUSTOMER, 'select id from public.ai_usage'), []);
  assert.equal((await as(ADMIN, 'select count(*)::int n from public.ai_usage'))[0].n, 1);
  await assert.rejects(as(CUSTOMER, `insert into public.ai_usage (provider, model) values ('x', 'y')`), /permission denied|row-level security/);
});

test('13 can be re-run', async () => {
  await db.exec(supabaseCompatible(fs.readFileSync(path.join(migrations, '13_ai_assistant.sql'), 'utf8')));
  assert.equal((await rows("select count(*)::int n from public.support_conversations where handled_by not in ('ai', 'staff')"))[0].n, 0);
});

// ---------------------------------------------------------------------------------------------
// 14_resume_ai: turn the assistant back on after a handoff
// ---------------------------------------------------------------------------------------------
test('the customer or the store can turn the assistant back on; outsiders and closed chats cannot', async () => {
  const [conv] = await as(OTHER, 'select * from public.open_support_conversation()');
  await as(OTHER, `select public.handoff_to_staff($1::uuid)`, [conv.id]);
  assert.equal((await convRow(OTHER, conv.id))[0].handled_by, 'staff');

  await assert.rejects(as(CUSTOMER, 'select public.resume_ai_assistant($1::uuid)', [conv.id]), /CONVERSATION_NOT_FOUND/);
  const [back] = await as(OTHER, 'select * from public.resume_ai_assistant($1::uuid)', [conv.id]);
  assert.deepEqual([back.handled_by, back.staff_unread, back.handoff_reason, back.last_sender_role], ['ai', 0, null, 'assistant']);
  const count = async () => (await as(OTHER, `select count(*)::int n from public.support_messages where conversation_id = $1::uuid`, [conv.id]))[0].n;
  const before = await count();
  await as(OTHER, 'select public.resume_ai_assistant($1::uuid)', [conv.id]);
  assert.equal(await count(), before, 'already on: no second message');

  await as(OTHER, `select public.handoff_to_staff($1::uuid)`, [conv.id]);
  const [byStaff] = await as(ADMIN, 'select * from public.resume_ai_assistant($1::uuid)', [conv.id]);
  assert.equal(byStaff.handled_by, 'ai', 'staff can hand it back to the assistant');
  await as(ADMIN, 'select public.close_support_conversation($1::uuid)', [conv.id]);
  await assert.rejects(as(OTHER, 'select public.resume_ai_assistant($1::uuid)', [conv.id]), /CONVERSATION_CLOSED/);
  await assert.rejects(as(null, 'select public.resume_ai_assistant($1::uuid)', [conv.id]), /permission denied/);
});

// ---------------------------------------------------------------------------------------------
// 15_assistant_cards: product cards (max 3) and an order card on assistant replies
// ---------------------------------------------------------------------------------------------
test('assistant replies carry up to 3 product cards and only the customer\'s own order', async () => {
  const [conv] = await as(CUSTOMER, 'select * from public.open_support_conversation()');
  if (conv.handled_by !== 'ai') await as(CUSTOMER, 'select public.resume_ai_assistant($1::uuid)', [conv.id]);
  const [tee, jacket, shirt, jean] = [await productId('AT001'), await productId('AK001'), await productId('SM001'), await productId('QJ001')];
  const mine = (await rows('select id from public.orders where user_id = $1::uuid limit 1', [CUSTOMER]))[0].id;
  const others = (await rows('select id from public.orders where user_id <> $1::uuid limit 1', [CUSTOMER]))[0]?.id ?? null;

  const [reply] = await asService(`select * from public.post_assistant_reply($1::uuid, 'Gợi ý cho bạn', $2::uuid[], $3::uuid)`,
    [conv.id, [jacket, tee, jacket, '00000000-0000-0000-0000-00000000dead', shirt, jean], mine]);
  assert.deepEqual(reply.product_ids, [jacket, tee, shirt], 'order kept, duplicates and unknown ids dropped, max 3');
  assert.equal(reply.product_id, jacket, 'old apps still see the first card');
  assert.equal(reply.order_id, mine);

  if (others) {
    const [foreign] = await asService(`select * from public.post_assistant_reply($1::uuid, 'x', '{}', $2::uuid)`, [conv.id, others]);
    assert.equal(foreign.order_id, null, 'another customer\'s order is never attached');
  }
  await assert.rejects(as(CUSTOMER, `select public.post_assistant_reply($1::uuid, 'giả mạo')`, [conv.id]), /permission denied/);
  assert.equal((await convRow(CUSTOMER, conv.id))[0].last_sender_role, 'assistant');
});

test('Apriori rule replacement is atomic, readable by visitors and writable only by service role', async () => {
  const products = await rows('select id from public.products where is_active order by code limit 2');
  assert.equal(products.length, 2);
  const rule = { antecedent_ids: [products[0].id], consequent_ids: [products[1].id], support: 0.2, confidence: 0.5, lift: 1.5 };
  const sql = 'select public.replace_association_rules($1::jsonb) as count';
  assert.equal((await asService(sql, [JSON.stringify([rule])]))[0].count, 1);
  const previous = await rows('select antecedent_ids, consequent_ids, support from public.association_rules');
  await assert.rejects(asService(sql, [JSON.stringify([{ ...rule, support: -1 }])]), /Invalid association rule/);
  await assert.rejects(asService(sql, [JSON.stringify([{ ...rule, consequent_ids: [products[0].id] }])]), /Invalid association rule/);
  await assert.rejects(asService(sql, [JSON.stringify([{ ...rule, consequent_ids: [U(999999)] }])]), /unknown or inactive/);
  assert.deepEqual(await rows('select antecedent_ids, consequent_ids, support from public.association_rules'), previous);
  for (const user of [null, CUSTOMER, MANAGER_CN01]) {
    await assert.rejects(as(user, sql, ['[]']), /permission denied/);
  }
  assert.equal((await as(null, 'select count(*)::int as n from public.association_rules'))[0].n, 1);
  await db.exec(supabaseCompatible(fs.readFileSync(path.join(migrations, '17_apriori_publish.sql'), 'utf8')));
  assert.equal((await rows('select count(*)::int as n from public.association_rules'))[0].n, 1);
});
