const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { PGlite } = require('@electric-sql/pglite');

const directory = path.join(__dirname, '../../database/migrations');
const migration = name => fs.readFileSync(path.join(directory, name), 'utf8')
  .replace(/create extension if not exists vector with schema extensions;/i, '')
  .replace(/extensions\.vector\(1536\)/g, 'text')
  .replace(/create extension if not exists pg_cron;/i, '');
const db = new PGlite();
const U = n => '00000000-0000-0000-0000-' + String(n).padStart(12, '0');
const ADMIN = U(7001), M1 = U(7002), M2 = U(7003), CUSTOMER = U(7004), MISSING = U(7005);
const ONE = U(7101), TWO = U(7102), STAFF_OWN_OTHER = U(7103);
let b1, b2;
const rows = async (sql, params) => (await db.query(sql, params)).rows;
async function as(user, sql, params) {
  await db.exec('set role ' + (user ? 'authenticated' : 'anon'));
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user ?? '']);
  try { return await rows(sql, params); }
  finally { await db.exec('reset role'); await db.query("select set_config('request.jwt.claim.sub','',false)"); }
}
async function rpc(user, name, args = '', params = []) {
  return (await as(user, 'select public.' + name + '(' + args + ') as value', params))[0].value;
}
before(async () => {
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema extensions; create schema auth; create schema storage; create schema cron;
    grant usage on schema public,auth to anon,authenticated,service_role;
    create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}'::jsonb);
    create function auth.uid() returns uuid language sql stable as $fn$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $fn$;
    create function auth.role() returns text language sql stable as $fn$ select current_user::text $fn$;
    grant execute on function auth.uid() to anon,authenticated,service_role;
    grant execute on function auth.role() to anon,authenticated,service_role;
    create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text);
    create table cron.job(jobname text primary key,schedule text,command text);
    create function cron.schedule(n text,s text,c text) returns bigint language sql as $fn$
      insert into cron.job values(n,s,c) on conflict(jobname) do update set command=excluded.command returning 1::bigint $fn$;
    alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
    alter default privileges in schema public grant all on functions to anon,authenticated,service_role;
    alter default privileges in schema public grant all on sequences to anon,authenticated,service_role;
  `);
  for (const file of fs.readdirSync(directory).filter(name => /^\d\d_.*\.sql$/.test(name)).sort()) await db.exec(migration(file));
  for (const [id, name] of [[ADMIN, 'Admin'], [M1, 'Manager 1'], [M2, 'Manager 2'], [CUSTOMER, 'Customer'], [MISSING, 'Missing']]) {
    await db.query("insert into auth.users(id,email,raw_user_meta_data) values($1,$2,$3)", [id, id + '@test.local', JSON.stringify({ full_name: name, role: 'admin' })]);
  }
  b1 = (await rows("select id from public.branches where code='CN01'"))[0].id;
  b2 = (await rows("select id from public.branches where code='CN02'"))[0].id;
  await db.query("update public.profiles set role='admin' where id=$1", [ADMIN]);
  await db.query("update public.profiles set role='manager',branch_id=$1 where id=$2", [b1, M1]);
  await db.query("update public.profiles set role='manager',branch_id=$1 where id=$2", [b2, M2]);
  await db.query("delete from public.profiles where id=$1", [MISSING]);
  for (const [id, branch, user] of [[ONE, b1, CUSTOMER], [TWO, b2, CUSTOMER], [STAFF_OWN_OTHER, b2, M1]]) {
    await db.query(`insert into public.orders(id,order_code,user_id,branch_id,total_amount,subtotal_amount,customer_name,customer_phone)
      values($1,$2,$3,$4,149000,149000,'Khách thử','0912345678')`, [id, 'TEST-' + id.slice(-4), user, branch]);
  }
  const variant = (await rows("select id,product_id from public.product_variants where sku='AT001-BLACK-M'"))[0];
  await db.query('insert into public.order_items(order_id,variant_id,product_id,quantity,unit_price) values($1,$2,$3,1,149000)', [ONE, variant.id, variant.product_id]);
});
after(async () => db.close());

test('admin sees all branches; staff context and aggregates are scoped on the server', async () => {
  assert.equal((await rpc(ADMIN, 'get_admin_context')).branches.length, 3);
  assert.deepEqual((await rpc(M1, 'get_admin_context')).branches.map(b => b.id), [b1]);
  assert.deepEqual((await rpc(M2, 'get_admin_context')).branches.map(b => b.id), [b2]);
  assert.equal((await rpc(ADMIN, 'get_admin_dashboard')).order_count, 3);
  assert.equal((await rpc(M1, 'get_admin_dashboard')).order_count, 1);
  assert.equal((await rpc(M2, 'get_admin_dashboard')).order_count, 2);
  assert.equal((await rpc(ADMIN, 'get_admin_dashboard', '$1', [b2])).order_count, 2);
});

test('direct RPC requests with a forged branch fail with insufficient_privilege', async () => {
  for (const name of ['get_admin_dashboard', 'get_admin_orders', 'get_admin_inventory']) {
    await assert.rejects(rpc(M1, name, '$1', [b2]), error => error.code === '42501' && /FORBIDDEN/.test(error.message));
    await assert.rejects(rpc(M2, name, '$1', [b1]), /FORBIDDEN/);
  }
});

test('anonymous, customer and missing-profile identities cannot call any admin data endpoint', async () => {
  for (const user of [null, CUSTOMER, MISSING]) {
    for (const name of ['get_admin_context', 'get_admin_dashboard', 'get_admin_orders', 'get_admin_inventory']) {
      await assert.rejects(rpc(user, name), error => error.code === '42501');
    }
    await assert.rejects(rpc(user, 'get_admin_order', '$1', [ONE]), error => error.code === '42501');
  }
  assert.equal((await rows('select role from public.profiles where id=$1', [CUSTOMER]))[0].role, 'customer', 'metadata does not grant admin');
  await assert.rejects(as(CUSTOMER, "update public.profiles set role='admin' where id=$1", [CUSTOMER]), /permission denied/);
});

test('raw orders and order_items RLS do not allow staff to bypass branch scope via ownership', async () => {
  assert.deepEqual((await as(M1, 'select id from public.orders order by id')).map(o => o.id), [ONE]);
  assert.equal((await as(M2, 'select id from public.order_items')).length, 0);
  assert.equal((await as(CUSTOMER, 'select id from public.orders')).length, 2);
  await assert.rejects(rpc(M1, 'get_admin_order', '$1', [TWO]), /ORDER_NOT_FOUND/);
  await assert.rejects(rpc(M1, 'get_admin_order', '$1', [STAFF_OWN_OTHER]), /ORDER_NOT_FOUND/);
  assert.equal((await rpc(ADMIN, 'get_admin_order', '$1', [TWO])).id, TWO);
  const own = await rpc(M1, 'get_admin_order', '$1', [ONE]);
  assert.equal(own.items.length, 1);
  assert.equal(own.customer_phone, '0912345678');
});

test('raw physical/reserved inventory is private; public availability and catalog still work', async () => {
  const privateRows = await as(M1, 'select branch_id from public.inventory');
  assert.ok(privateRows.length);
  assert.ok(privateRows.every(row => row.branch_id === b1));
  assert.equal((await as(CUSTOMER, 'select * from public.inventory')).length, 0);
  await assert.rejects(as(null, 'select * from public.inventory'), /permission denied/);
  const availability = await rpc(null, 'get_catalog_availability'); // SETOF, use direct query below for every row.
  assert.ok(availability);
  const stock = await as(null, 'select * from public.get_catalog_availability()');
  assert.ok(stock.some(row => row.branch_id === b2));
  assert.deepEqual(Object.keys(stock[0]).sort(), ['available_quantity', 'branch_id', 'variant_id']);
  const publicCatalog = await as(null, 'select id,total_available from public.v_product_catalog order by id');
  assert.ok(publicCatalog.length);
  assert.deepEqual(await as(M1, 'select id,total_available from public.v_product_catalog order by id'), publicCatalog);
  assert.ok((await as(null, 'select * from public.v_inventory_available')).length);
  const management = await rpc(M1, 'get_admin_inventory', '$1,100', [null]);
  assert.ok(management.items.length);
  assert.ok(management.items.every(row => row.branch_id === b1));
  assert.ok(Object.hasOwn(management.items[0], 'reserved_quantity'));
});

test('legacy mutation RPCs reject cross-branch staff requests, including staff-owned outside orders', async () => {
  const variant = (await rows("select id from public.product_variants where sku='AT001-BLACK-M'"))[0].id;
  await assert.rejects(rpc(M1, 'restock', '$1,$2,1', [b2, variant]), /FORBIDDEN/);
  await assert.rejects(rpc(M1, 'update_order_status', "$1,'cancelled'", [TWO]), /ORDER_NOT_FOUND/);
  await assert.rejects(rpc(M1, 'update_order_status', "$1,'cancelled'", [STAFF_OWN_OTHER]), /ORDER_NOT_FOUND/);
  await rpc(M1, 'update_order_status', "$1,'confirmed'", [ONE]);
  assert.equal((await rows('select status from public.orders where id=$1', [ONE]))[0].status, 'confirmed');
  assert.equal((await rows('select status from public.orders where id=$1', [TWO]))[0].status, 'pending');
  await rpc(ADMIN, 'update_order_status', "$1,'confirmed'", [TWO]);
  assert.equal((await rows('select status from public.orders where id=$1', [TWO]))[0].status, 'confirmed');
});

test('permission changes apply to the same identity immediately without new JWT claims', async () => {
  await db.query("update public.profiles set role='customer',branch_id=null where id=$1", [M1]);
  await assert.rejects(rpc(M1, 'get_admin_context'), /FORBIDDEN/);
  await db.query("update public.profiles set role='manager',branch_id=$1 where id=$2", [b2, M1]);
  assert.equal((await rpc(M1, 'get_admin_context')).branch_id, b2);
  await assert.rejects(rpc(M1, 'get_admin_orders', '$1', [b1]), /FORBIDDEN/);
  await db.query("update public.profiles set branch_id=$1 where id=$2", [b1, M1]);
  await db.query('update public.branches set is_active=false where id=$1', [b1]);
  await assert.rejects(rpc(M1, 'get_admin_context'), /FORBIDDEN/);
  await db.query('update public.branches set is_active=true where id=$1', [b1]);
});

test('admin lists paginate within the authorized set and migration 18 is rerunnable', async () => {
  const first = await rpc(ADMIN, 'get_admin_orders', 'null,1,0');
  const second = await rpc(ADMIN, 'get_admin_orders', 'null,1,1');
  assert.equal(first.total, 3);
  assert.equal(first.items.length, 1);
  assert.notEqual(first.items[0].id, second.items[0].id);
  assert.equal((await rpc(M1, 'get_admin_orders', 'null,1,100')).total, 1);
  await db.exec(migration('18_admin_workspace.sql'));
  await db.exec(migration('19_admin_products.sql'));
  await db.exec(migration('20_branch_inventory.sql'));
  await db.exec(migration('21_order_processing.sql'));
  await assert.rejects(rpc(M1, 'get_admin_orders', '$1', [b2]), /FORBIDDEN/);
});

function load(relative, mocks = {}) {
  const file = path.join(__dirname, '../src', relative), exports = {};
  const output = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function('require', 'exports', output)(name => {
    assert.ok(Object.hasOwn(mocks, name), 'Unexpected import: ' + name);
    return mocks[name];
  }, exports);
  return exports;
}
test('client scope rejects customers/unassigned staff and login redirects stay internal', () => {
  const { validateAdminContext, resolveAdminBranch, adminReturnPath } = load('services/admin-access.ts');
  const manager = { user_id: M1, role: 'manager', branch_id: b1, branches: [{ id: b1, is_active: true }] };
  assert.equal(resolveAdminBranch(manager, null), b1);
  assert.throws(() => resolveAdminBranch(manager, b2), /FORBIDDEN/);
  assert.throws(() => validateAdminContext({ ...manager, branch_id: null }), /FORBIDDEN/);
  assert.throws(() => validateAdminContext({ ...manager, role: 'customer' }), /FORBIDDEN/);
  const admin = { ...manager, role: 'admin', branch_id: null, branches: [{ id: b1 }, { id: b2 }] };
  assert.equal(resolveAdminBranch(admin, null), null);
  assert.equal(resolveAdminBranch(admin, b2), b2);
  for (const invalid of ['https://evil.test', '//evil.test', '/admin/login', '/admin?next=//evil.test', '/admin/orders/../login']) {
    assert.equal(adminReturnPath(invalid), '/admin');
  }
  assert.equal(adminReturnPath('/admin/orders/' + ONE), '/admin/orders/' + ONE);
});

test('admin password login verifies backend context and signs out rejected identities', async () => {
  const calls = [];
  let denied = true;
  const api = load('api/adminWorkspaceApi.ts', {
    './client': { db: () => ({
      auth: {
        signInWithPassword: async input => { calls.push(input); return { error: null }; },
        signOut: async input => { calls.push(input); return { error: null }; },
      },
      rpc: async name => { assert.equal(name, 'get_admin_context'); return denied
        ? { error: new Error('FORBIDDEN'), data: null }
        : { error: null, data: { user_id: ADMIN, role: 'admin', branches: [] } }; },
    }) },
    './errors': { unwrap: result => { if (result.error) throw result.error; return result.data; } },
    '../services/admin-access': load('services/admin-access.ts'),
  });
  await assert.rejects(api.signInAdmin(' admin@test.local ', 'PASSWORD'), /FORBIDDEN/);
  assert.deepEqual(calls[1], { scope: 'local' });
  denied = false;
  assert.equal((await api.signInAdmin(' admin@test.local ', 'PASSWORD')).role, 'admin');
  assert.equal(calls[2].email, 'admin@test.local');
});
