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
  await setupInventory();
});
after(async () => db.close());


const PRODUCT=U(9001), STOP_PRODUCT=U(9002);
const FREE=U(9011), FULL=U(9012), EMPTY=U(9013), NEW=U(9014), STOP_VARIANT=U(9015), STOP_PARENT=U(9016);
let b3;
async function setupInventory() {
  const category=(await rows("select category_id from public.products where code='AT001'"))[0].category_id;
  await db.query("insert into public.products(id,code,name,category_id,fit,base_price,customer_group,is_active) values($1,'INVTEST','Kho kiểm thử',$3,'regular',100000,'unisex',true),($2,'INVTEST-STOP','Kho ngừng bán',$3,'regular',100000,'unisex',false)",
    [PRODUCT,STOP_PRODUCT,category]);
  for(const [id,sku,color,size,active,parent] of [
    [FREE,'INVTEST-FREE-M','black','M',true,PRODUCT],[FULL,'INVTEST-FULL-L','black','L',true,PRODUCT],
    [EMPTY,'INVTEST-EMPTY-S','black','S',true,PRODUCT],[NEW,'INVTEST-NEW-XL','black','XL',true,PRODUCT],
    [STOP_VARIANT,'INVTEST-STOP-V-M','white','M',false,PRODUCT],[STOP_PARENT,'INVTEST-STOP-P-M','gray','M',true,STOP_PRODUCT],
  ]) await db.query('insert into public.product_variants(id,product_id,sku,color_code,color_name,size,is_active) values($1,$2,$3,$4,$5,$6,$7)',
    [id,parent,sku,color,color==='black'?'Đen':color==='white'?'Trắng':'Xám',size,active]);
  b3=(await rows("select id from public.branches where code='CN03'"))[0].id;
  for(const [branch,id,quantity,reserved] of [
    [b1,FREE,10,3],[b1,FULL,5,5],[b1,EMPTY,0,0],[b1,STOP_VARIANT,9,2],[b1,STOP_PARENT,6,1],
    [b2,FREE,100,20],[b2,FULL,3,1],[b2,EMPTY,0,0],[b2,STOP_VARIANT,12,0],
    [b3,FREE,50,10],
  ]) await db.query('insert into public.inventory(branch_id,variant_id,quantity,reserved_quantity) values($1,$2,$3,$4)',[branch,id,quantity,reserved]);
  await db.query('update public.branches set is_active=false where id=$1',[b3]);
}
function report(uid,{branch=null,limit=100,offset=0,search='INVTEST',stock='all',sale='all'}={}) {
  return rpc(uid,'get_admin_inventory','$1,$2,$3,$4,$5,$6',[branch,limit,offset,search,stock,sale]);
}
test('Admin gets every branch, staff gets only its assigned branch, and totals follow the same scope',async()=>{
  const all=await report(ADMIN), first=await report(M1), second=await report(M2);
  assert.equal(all.total,12);
  assert.deepEqual(all.totals,{quantity:195,reserved_quantity:42,sellable_quantity:89});
  assert.deepEqual(first.totals,{quantity:30,reserved_quantity:11,sellable_quantity:7});
  assert.deepEqual(second.totals,{quantity:115,reserved_quantity:21,sellable_quantity:82});
  assert.equal(first.total,6); assert.equal(second.total,5);
  assert.ok(first.items.every(row=>row.branch_id===b1)); assert.ok(second.items.every(row=>row.branch_id===b2));
  assert.deepEqual((await report(ADMIN,{branch:b1})).totals,first.totals);
  assert.ok(Number.isFinite(Date.parse(all.generated_at)));
});
test('three quantities distinguish physical, held, sellable, stopped and missing inventory',async()=>{
  const data=await report(M1);
  const free=data.items.find(row=>row.variant_id===FREE), held=data.items.find(row=>row.variant_id===FULL), missing=data.items.find(row=>row.variant_id===NEW);
  assert.deepEqual([free.quantity,free.reserved_quantity,free.available_quantity,free.sellable_quantity],[10,3,7,7]);
  assert.deepEqual([held.quantity,held.reserved_quantity,held.sellable_quantity],[5,5,0]);
  assert.equal(missing.has_inventory,false); assert.equal(missing.inventory_updated_at,null);
  assert.deepEqual([missing.quantity,missing.reserved_quantity,missing.sellable_quantity],[0,0,0]);
  for(const id of [STOP_VARIANT,STOP_PARENT]) {
    const row=data.items.find(row=>row.variant_id===id);
    assert.ok(row.quantity>0); assert.ok(row.available_quantity>0); assert.equal(row.sellable_quantity,0); assert.equal(row.sales_enabled,false);
  }
  const closed=await report(ADMIN,{branch:b3});
  assert.equal(closed.total,1,'closed branches have no virtual zero rows');
  assert.equal(closed.items[0].branch_is_active,false); assert.equal(closed.items[0].quantity,50);
  assert.equal(closed.items[0].sellable_quantity,0);
});
test('stock and selling filters run before both aggregation and pagination',async()=>{
  const available=await report(M1,{stock:'available'});
  assert.deepEqual(available.items.map(row=>row.variant_id),[FREE]); assert.equal(available.totals.sellable_quantity,7);
  const unavailable=await report(M1,{stock:'unavailable'});
  assert.equal(unavailable.total,5); assert.equal(unavailable.totals.sellable_quantity,0);
  assert.equal((await report(M1,{stock:'reserved'})).total,4);
  const notStocked=await report(M1,{stock:'not_stocked'});
  assert.deepEqual(notStocked.items.map(row=>row.variant_id),[NEW]);
  const selling=await report(M1,{sale:'selling'}), stopped=await report(M1,{sale:'stopped'});
  assert.equal(selling.total,4); assert.deepEqual(selling.totals,{quantity:15,reserved_quantity:8,sellable_quantity:7});
  assert.equal(stopped.total,2); assert.deepEqual(stopped.totals,{quantity:15,reserved_quantity:3,sellable_quantity:0});
  assert.equal((await report(M1,{sale:'stopped',stock:'reserved'})).total,2);
  const empty=await report(M1,{sale:'stopped',stock:'not_stocked'});
  assert.equal(empty.total,0); assert.deepEqual(empty.items,[]); assert.deepEqual(empty.totals,{quantity:0,reserved_quantity:0,sellable_quantity:0});
});
test('server totals include every filtered result even on later or empty pages',async()=>{
  const all=await report(ADMIN), first=await report(ADMIN,{limit:3}), second=await report(ADMIN,{limit:3,offset:3}), beyond=await report(ADMIN,{offset:999});
  assert.equal(first.items.length,3); assert.equal(second.items.length,3);
  assert.deepEqual(first.items,all.items.slice(0,3)); assert.deepEqual(second.items,all.items.slice(3,6));
  assert.deepEqual(first.totals,all.totals); assert.deepEqual(second.totals,all.totals);
  assert.equal(beyond.total,all.total); assert.equal(beyond.items.length,0); assert.deepEqual(beyond.totals,all.totals);
  assert.equal((await report(ADMIN,{limit:0,offset:-100})).items.length,1);
});
test('search supports product code, SKU, colour and size with literal special characters',async()=>{
  assert.equal((await report(M1,{search:'INVTEST-FREE-M'})).total,1);
  assert.equal((await report(M1,{search:'Kho kiểm thử'})).total,5);
  const black=(await report(M1,{search:'Đen'})).items;
  assert.equal(black.filter(row=>row.product_id===PRODUCT).length,4);
  assert.equal((await report(M1,{search:'XL'})).items[0].variant_id,NEW);
  for(const text of ['%','_',"' OR 1=1 --"]) assert.equal((await report(M1,{search:text})).total,0);
});
test('forged branches and unsupported identities cannot obtain rows or aggregate counts',async()=>{
  await assert.rejects(report(M1,{branch:b2}),e=>e.code==='42501'&&/FORBIDDEN/.test(e.message));
  await assert.rejects(report(M2,{branch:b1}),e=>e.code==='42501');
  await assert.rejects(report(M1,{branch:b3,stock:'bad'}),e=>e.code==='42501','branch check occurs before filter errors');
  for(const uid of [null,CUSTOMER,MISSING]) await assert.rejects(report(uid),e=>e.code==='42501');
  assert.ok((await as(M1,'select branch_id from public.inventory')).every(row=>row.branch_id===b1));
  assert.equal((await as(CUSTOMER,'select * from public.inventory')).length,0);
  await assert.rejects(as(null,'select * from public.inventory'),/permission denied/);
  await assert.rejects(as(M1,'update public.inventory set quantity=999 where variant_id=$1',[FREE]),/permission denied/);
});
test('invalid filter input is rejected; normal public shopping availability remains global and active-only',async()=>{
  for(const input of [{stock:'invalid'},{sale:'invalid'},{search:'x'.repeat(201)}]) await assert.rejects(report(ADMIN,input),/INVALID_REQUEST/);
  const publicStock=await as(null,'select * from public.get_catalog_availability() where variant_id=$1',[FREE]);
  assert.equal(publicStock.length,2);
  assert.ok(publicStock.some(row=>row.branch_id===b2));
  assert.ok(publicStock.every(row=>row.branch_id!==b3));
  assert.equal((await as(null,'select * from public.get_catalog_availability() where variant_id in ($1,$2)',[STOP_VARIANT,STOP_PARENT])).length,0);
});
test('branch reassignment and revocation take effect on the next request with the same user identity',async()=>{
  await db.query('update public.profiles set branch_id=$1 where id=$2',[b2,M1]);
  assert.deepEqual((await report(M1)).totals,{quantity:115,reserved_quantity:21,sellable_quantity:82});
  await assert.rejects(report(M1,{branch:b1}),e=>e.code==='42501');
  await db.query('update public.profiles set branch_id=$1 where id=$2',[b3,M1]);
  await assert.rejects(report(M1),e=>e.code==='42501');
  await db.query("update public.profiles set role='customer',branch_id=null where id=$1",[M1]);
  await assert.rejects(report(M1),e=>e.code==='42501');
  await db.query("update public.profiles set role='manager',branch_id=$1 where id=$2",[b1,M1]);
});
test('migration 20 is rerunnable, upgrades the old signature without ambiguity and does not mutate stock',async()=>{
  const snapshot=await rows('select id,quantity,reserved_quantity,updated_at from public.inventory order by id');
  await db.exec(migration('18_admin_workspace.sql')); await db.exec(migration('19_admin_products.sql')); await db.exec(migration('20_branch_inventory.sql'));
  await db.exec(migration('20_branch_inventory.sql'));
  await db.exec(migration('21_order_processing.sql'));
  assert.equal((await rows("select count(*)::int n from pg_proc where pronamespace='public'::regnamespace and proname='get_admin_inventory'"))[0].n,1);
  const oldCaller=await rpc(ADMIN,'get_admin_inventory','null,1,0,$1',['INVTEST']);
  assert.equal(oldCaller.items.length,1); assert.equal(oldCaller.total,12); assert.equal(oldCaller.totals.quantity,195);
  await assert.rejects(report(M1,{branch:b2}),e=>e.code==='42501');
  assert.deepEqual(await rows('select id,quantity,reserved_quantity,updated_at from public.inventory order by id'),snapshot);
});
function load(relative,mocks={}) {
  const exports={}, output=ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src',relative),'utf8'),
    {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  new Function('require','exports',output)(name=>{assert.ok(Object.hasOwn(mocks,name),'Unexpected import '+name);return mocks[name]},exports);
  return exports;
}
test('inventory API forwards every filter to the scoped RPC, including defaults',async()=>{
  const calls=[], data={total:0,items:[],totals:{quantity:0,reserved_quantity:0,sellable_quantity:0},generated_at:'2026-12-06T00:00:00Z'};
  const api=load('api/adminWorkspaceApi.ts',{
    './client':{db:()=>({rpc:async(name,args)=>{calls.push({name,args});return{data,error:null}}})},
    './errors':{unwrap:result=>result.data},'../services/admin-access':{validateAdminContext:value=>value},
  });
  assert.equal(await api.getAdminInventory({branchId:b1,search:'SKU',offset:25,stockFilter:'reserved',saleFilter:'selling'}),data);
  assert.deepEqual(calls[0],{name:'get_admin_inventory',args:{p_branch_id:b1,p_search:'SKU',p_offset:25,p_limit:25,p_stock_filter:'reserved',p_sale_filter:'selling'}});
  await api.getAdminInventory({branchId:null});
  assert.deepEqual(calls[1].args,{p_branch_id:null,p_search:null,p_offset:0,p_limit:25,p_stock_filter:'all',p_sale_filter:'all'});
});
test('status labels distinguish held-out, empty, unstocked, stopped and closed rows without arbitrary low-stock thresholds',async()=>{
  const {inventoryStatus,inventoryNumber}=load('services/admin-inventory.ts');
  const data=await report(M1);
  for(const [id,label] of [[FREE,'Còn hàng'],[FULL,'Đã giữ hết'],[EMPTY,'Hết hàng'],[NEW,'Chưa nhập kho'],[STOP_VARIANT,'Ngừng kinh doanh'],[STOP_PARENT,'Ngừng kinh doanh']])
    assert.equal(inventoryStatus(data.items.find(row=>row.variant_id===id)).label,label);
  assert.equal(inventoryStatus((await report(ADMIN,{branch:b3})).items[0]).label,'Chi nhánh đóng');
  assert.equal(inventoryNumber(1234),'1.234');
});
