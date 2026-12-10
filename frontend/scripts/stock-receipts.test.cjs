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
async function setupBase() {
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
}

after(async () => db.close());




const V1=U(8901),V2=U(8902), PRODUCT=U(8900);
let seq=10000;
const key=()=>U(++seq);
before(async()=>{
  await setupBase();
  const category=(await rows("select category_id from public.products where code='AT001'"))[0].category_id;
  await db.query("insert into public.products(id,code,name,category_id,fit,base_price,customer_group) values($1,'RECTEST','Hàng nhập kiểm thử',$2,'regular',100000,'unisex')",[PRODUCT,category]);
  for(const [id,sku,size] of [[V1,'RECTEST-M','M'],[V2,'RECTEST-L','L']])
    await db.query("insert into public.product_variants(id,product_id,sku,color_code,color_name,size) values($1,$2,$3,'black','Đen',$4)",[id,PRODUCT,sku,size]);
  await db.query('insert into public.inventory(branch_id,variant_id,quantity,reserved_quantity) values($1,$2,20,3)',[b1,V1]);
});
const create=(user=M1,items=[{variant_id:V1,quantity:5}],branch=b1,request=key(),note=null)=>
  rpc(user,'create_stock_receipt','$1,$2::jsonb,$3,$4',[branch,JSON.stringify(items),request,note]);
const confirm=(user,id)=>rpc(user,'confirm_stock_receipt','$1',[id]);
const detail=(user,id)=>rpc(user,'get_stock_receipt','$1',[id]);
const stock=async(branch=b1,variant=V1)=>(await rows('select quantity,reserved_quantity from public.inventory where branch_id=$1 and variant_id=$2',[branch,variant]))[0]??null;

test('draft has SKU snapshots and actor/time but never creates or increases inventory',async()=>{
  const before=await stock(), result=await create(M1,[{variant_id:V1,quantity:5},{variant_id:V2,quantity:8}]);
  assert.equal(result.repeated,false);const r=result.receipt;
  assert.equal(r.status,'draft');assert.equal(r.created_by_name,'Manager 1');assert.equal(r.created_by_role,'manager');
  assert.ok(r.created_at);assert.equal(r.confirmed_at,null);assert.equal(r.items.length,2);
  assert.deepEqual(r.items.map(i=>i.sku).sort(),['RECTEST-L','RECTEST-M']);
  assert.deepEqual(await stock(),before);assert.equal(await stock(b1,V2),null);
  assert.equal(r.request_payload,undefined);assert.equal(r.request_id,undefined);
});
test('confirmation adds every line, creates missing stock, preserves held stock and records actor/time once',async()=>{
  const before=await stock(), r=(await create(M1,[{variant_id:V1,quantity:5},{variant_id:V2,quantity:8}])).receipt;
  const done=await confirm(ADMIN,r.id);
  assert.equal(done.repeated,false);assert.equal(done.receipt.status,'confirmed');
  assert.equal(done.receipt.created_by_name,'Manager 1');assert.equal(done.receipt.confirmed_by_name,'Admin');
  assert.equal(done.receipt.confirmed_by_role,'admin');assert.ok(done.receipt.confirmed_at);
  assert.deepEqual(await stock(),{quantity:before.quantity+5,reserved_quantity:before.reserved_quantity});
  assert.deepEqual(await stock(b1,V2),{quantity:8,reserved_quantity:0});
  for(const user of [M1,ADMIN,M1]) {
    const again=await confirm(user,r.id);assert.equal(again.repeated,true);
    assert.equal(again.receipt.confirmed_at,done.receipt.confirmed_at);assert.equal(again.receipt.confirmed_by_name,'Admin');
  }
  assert.deepEqual(await stock(),{quantity:before.quantity+5,reserved_quantity:before.reserved_quantity});
  assert.deepEqual(await stock(b1,V2),{quantity:8,reserved_quantity:0});
});
test('draft retry canonicalizes item order and never duplicates; changed content/actor cannot reuse a key',async()=>{
  const request=key(), items=[{variant_id:V1,quantity:2},{variant_id:V2,quantity:3}];
  const first=await create(M1,items,b1,request,'  Xe giao sáng  ');
  const retry=await create(M1,[...items].reverse(),b1,request,'Xe giao sáng');
  assert.equal(retry.repeated,true);assert.equal(retry.receipt.id,first.receipt.id);
  await assert.rejects(create(M1,[{variant_id:V1,quantity:9}],b1,request,'Xe giao sáng'),/RECEIPT_REQUEST_CONFLICT/);
  await assert.rejects(create(ADMIN,items,b1,request,'Xe giao sáng'),/RECEIPT_REQUEST_CONFLICT/);
  await assert.rejects(create(ADMIN,items,b2,request,'Xe giao sáng'),/RECEIPT_REQUEST_CONFLICT/);
  await confirm(M1,first.receipt.id);
  assert.equal((await create(M1,items,b1,request,'Xe giao sáng')).receipt.status,'confirmed');
  assert.equal((await rows('select count(*)::int n from public.stock_receipts where request_id=$1',[request]))[0].n,1);
});
test('invalid quantities, duplicates, unknown/discontinued SKU and malformed payloads leave no receipt or stock change',async()=>{
  const before=await stock(), count=(await rows('select count(*)::int n from public.stock_receipts'))[0].n;
  const invalid=[[],null,{},[{variant_id:V1,quantity:0}],[{variant_id:V1,quantity:-1}],
    [{variant_id:V1,quantity:1.5}],[{variant_id:V1,quantity:2147483648}],[{variant_id:V1,quantity:'2'}],
    [{variant_id:'bad',quantity:1}],[{variant_id:key(),quantity:1}],
    [{variant_id:V1,quantity:1},{variant_id:V1,quantity:3}],Array(101).fill({variant_id:V1,quantity:1})];
  for(const items of invalid) await assert.rejects(create(M1,items),/INVALID_RECEIPT|INVALID_QUANTITY/);
  await assert.rejects(create(M1,undefined,null),/INVALID_RECEIPT/);
  await assert.rejects(create(M1,undefined,b1,null),/INVALID_RECEIPT/);
  await assert.rejects(create(M1,undefined,b1,key(),'x'.repeat(1001)),/INVALID_RECEIPT/);
  await db.query('update public.product_variants set is_active=false where id=$1',[V2]);
  await assert.rejects(create(M1,[{variant_id:V1,quantity:2},{variant_id:V2,quantity:3}]),/INVALID_RECEIPT/);
  await db.query('update public.product_variants set is_active=true where id=$1',[V2]);
  assert.equal((await rows('select count(*)::int n from public.stock_receipts'))[0].n,count);assert.deepEqual(await stock(),before);
});
test('failure on a later SKU rolls back all inventory changes and keeps the receipt draft',async()=>{
  const r=(await create(M1,[{variant_id:V1,quantity:7},{variant_id:V2,quantity:2147483647}])).receipt;
  const before=await stock(), before2=await stock(b1,V2);
  await assert.rejects(confirm(M1,r.id),/integer out of range/);
  assert.deepEqual(await stock(),before);assert.deepEqual(await stock(b1,V2),before2);
  assert.equal((await detail(M1,r.id)).status,'draft');assert.equal((await detail(M1,r.id)).confirmed_at,null);
});
test('discontinued SKU or closed branch cannot be confirmed and no stock is changed',async()=>{
  const r=(await create(M1)).receipt,before=await stock();
  await db.query('update public.product_variants set is_active=false where id=$1',[V1]);
  await assert.rejects(confirm(M1,r.id),/INVALID_RECEIPT/);
  await db.query('update public.product_variants set is_active=true where id=$1',[V1]);
  await db.query('update public.branches set is_active=false where id=$1',[b1]);
  await assert.rejects(confirm(ADMIN,r.id),/INVALID_RECEIPT/);
  await assert.rejects(confirm(M1,r.id),/FORBIDDEN/);
  await assert.rejects(create(ADMIN),/INVALID_RECEIPT/);
  await db.query('update public.branches set is_active=true where id=$1',[b1]);
  assert.deepEqual(await stock(),before);assert.equal((await detail(M1,r.id)).status,'draft');
});
test('RPCs and raw RLS enforce branch scope; unsupported identities cannot create, view, list, search or confirm',async()=>{
  const own=(await create()).receipt,other=(await create(M2,undefined,b2)).receipt;
  await assert.rejects(create(M1,undefined,b2),/FORBIDDEN/);
  await assert.rejects(confirm(M1,other.id),/RECEIPT_NOT_FOUND/);
  await assert.rejects(detail(M1,other.id),/RECEIPT_NOT_FOUND/);
  assert.equal((await detail(ADMIN,other.id)).id,other.id);
  assert.equal((await as(M1,'select * from public.stock_receipts where id=$1',[other.id])).length,0);
  assert.equal((await as(M1,'select * from public.stock_receipt_items where receipt_id=$1',[other.id])).length,0);
  assert.equal((await as(M2,'select * from public.stock_receipt_items where receipt_id=$1',[other.id])).length,1);
  for(const uid of [CUSTOMER,MISSING,null]) {
    for(const [name,args,params] of [
      ['get_stock_receipt','$1',[own.id]],['confirm_stock_receipt','$1',[own.id]],
      ['get_stock_receipts','',[]],['search_receiving_skus','$1',[b1]],
      ['create_stock_receipt','$1,$2::jsonb,$3',[b1,JSON.stringify([{variant_id:V1,quantity:1}]),key()]]
    ]) await assert.rejects(rpc(uid,name,args,params),/FORBIDDEN|NOT_AUTHENTICATED|permission denied/);
  }
  await assert.rejects(rpc(M1,'search_receiving_skus','$1',[b2]),/FORBIDDEN/);
  await assert.rejects(rpc(M1,'get_stock_receipts','$1',[b2]),/FORBIDDEN/);
});
test('raw writes, internal helpers and legacy immediate restock cannot bypass receiving documents',async()=>{
  const r=(await create()).receipt,before=await stock();
  for(const uid of [M1,ADMIN]) {
    await assert.rejects(as(uid,"update public.stock_receipts set status='confirmed' where id=$1",[r.id]),/permission denied/);
    await assert.rejects(as(uid,'delete from public.stock_receipt_items where receipt_id=$1',[r.id]),/permission denied/);
    await assert.rejects(as(uid,'truncate public.stock_receipts cascade'),/permission denied/);
    await assert.rejects(as(uid,"insert into public.stock_receipt_items(receipt_id,variant_id,quantity,product_name,sku,color_name,size) values($1,$2,1,'fake','fake','x','M')",[r.id,V2]),/permission denied/);
    await assert.rejects(rpc(uid,'_normalize_receipt_items',"'[]'::jsonb"),/permission denied/);
    await assert.rejects(rpc(uid,'restock','$1,$2,3',[b1,V1]),/RECEIPT_REQUIRED/);
  }
  await assert.rejects(db.query('delete from public.stock_receipt_items where receipt_id=$1',[r.id]),/RECEIPT_READ_ONLY/);
  await assert.rejects(db.query("update public.stock_receipts set note='changed' where id=$1",[r.id]),/RECEIPT_READ_ONLY/);
  await confirm(M1,r.id);
  await assert.rejects(db.query("update public.stock_receipts set status='draft' where id=$1",[r.id]),/RECEIPT_READ_ONLY/);
  await assert.rejects(db.query('delete from public.stock_receipts where id=$1',[r.id]),/RECEIPT_READ_ONLY/);
  assert.equal((await stock()).quantity,before.quantity+5);
});
test('list search/status, totals and pages are scoped; SKU search is bounded and supports zero inventory',async()=>{
  for(let i=0;i<27;i++)await create(M1,[{variant_id:V1,quantity:1}],b1,key(),'PAGE-RECEIPT');
  await create(M2,[{variant_id:V1,quantity:1}],b2,key(),'PAGE-RECEIPT');
  const one=await rpc(M1,'get_stock_receipts','p_search=>$1',['PAGE-RECEIPT']);
  const two=await rpc(M1,'get_stock_receipts','p_search=>$1,p_offset=>25',['PAGE-RECEIPT']);
  assert.equal(one.total,27);assert.equal(one.items.length,25);assert.equal(two.items.length,2);
  assert.ok(one.items.every(r=>r.branch_id===b1));assert.ok(!one.items.some(r=>two.items.some(s=>s.id===r.id)));
  assert.equal((await rpc(ADMIN,'get_stock_receipts','p_search=>$1',['PAGE-RECEIPT'])).total,28);
  const code=one.items[0].receipt_code;
  assert.equal((await rpc(M1,'get_stock_receipts','p_search=>$1',[code])).total,1);
  const r=one.items[0];await confirm(M1,r.id);
  assert.equal((await rpc(M1,'get_stock_receipts',"p_search=>'PAGE-RECEIPT',p_status=>'confirmed'")).total,1);
  assert.equal((await rpc(M1,'get_stock_receipts',"p_search=>'PAGE-RECEIPT',p_status=>'draft'")).total,26);
  const found=await rpc(M1,'search_receiving_skus',"$1,'RECTEST'",[b1]);assert.equal(found.length,2);
  await assert.rejects(rpc(M1,'get_stock_receipts',"p_status=>'invalid'"),/INVALID_RECEIPT/);
});
test('snapshots survive catalog/profile edits; branch reassignment and role revocation take effect immediately',async()=>{
  const r=(await create()).receipt,first=r.items[0];
  await db.query("update public.profiles set full_name='Renamed' where id=$1",[M1]);
  await db.query("update public.product_variants set sku='RECTEST-M-RENAMED' where id=$1",[V1]);
  assert.equal((await detail(M1,r.id)).created_by_name,'Manager 1');
  assert.equal((await detail(M1,r.id)).items[0].sku,first.sku);
  await db.query('update public.profiles set branch_id=$1 where id=$2',[b2,M1]);
  await assert.rejects(confirm(M1,r.id),/RECEIPT_NOT_FOUND/);
  assert.equal((await as(M1,'select * from public.stock_receipts where id=$1',[r.id])).length,0);
  await db.query("update public.profiles set role='customer' where id=$1",[M1]);
  await assert.rejects(confirm(M1,r.id),/FORBIDDEN/);
  await db.query("update public.profiles set role='manager',branch_id=$1,full_name='Manager 1' where id=$2",[b1,M1]);
  await db.query("update public.product_variants set sku='RECTEST-M' where id=$1",[V1]);
});
test('migration reruns preserve receipts, audit snapshots and inventory',async()=>{
  const r=(await create()).receipt;await confirm(M1,r.id);
  const before=await detail(M1,r.id),qty=await stock();
  await db.exec(migration('22_stock_receipts.sql'));await db.exec(migration('22_stock_receipts.sql'));
  assert.deepEqual(await detail(M1,r.id),before);assert.deepEqual(await stock(),qty);
  assert.equal((await confirm(M1,r.id)).repeated,true);assert.deepEqual(await stock(),qty);
});

function load(relative,mocks={}) {
  const exports={}, output=ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src',relative),'utf8'),
    {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  new Function('exports','require',output)(exports,name=>{assert.ok(name in mocks,'Unexpected import: '+name);return mocks[name];});return exports;
}
test('client validates quantities and keeps one immutable create intent for retry',()=>{
  let calls=0;const service=load('services/stock-receipts.ts',{'../lib/uuid':{uuidv4:()=>{calls++;return 'one-key';}}});
  for(const quantity of ['','0','-2','1.5','1e2','2147483648','NaN'])
    assert.throws(()=>service.createReceiptIntent(b1,[{variant_id:V1,quantity}],''),/Số lượng/);
  assert.throws(()=>service.createReceiptIntent(null,[],''),/chi nhánh/);
  assert.throws(()=>service.createReceiptIntent(b1,[],''),/100 SKU/);
  assert.throws(()=>service.createReceiptIntent(b1,[{variant_id:V1,quantity:'1'},{variant_id:V1,quantity:'2'}],''),/trùng/);
  const intent=service.createReceiptIntent(b1,[{variant_id:V2,quantity:' 3 '},{variant_id:V1,quantity:'2'}],'  Nhập sáng  ');
  assert.equal(calls,1);assert.equal(intent.requestId,'one-key');assert.equal(intent.note,'Nhập sáng');
  assert.deepEqual(intent.items,[{variant_id:V1,quantity:2},{variant_id:V2,quantity:3}]);
});
test('API sends create UUID unchanged and confirms by receipt ID; filters never send all as a server status',async()=>{
  const calls=[],client={rpc:async(name,args)=>{calls.push({name,args});return {data:{receipt:{id:ONE},repeated:false},error:null};}};
  const api=load('api/stockReceiptsApi.ts',{'./client':{db:()=>client},'./errors':{unwrap:r=>r.data}});
  const intent={branchId:b1,requestId:key(),note:null,items:[{variant_id:V1,quantity:5}]};
  await api.createStockReceipt(intent);await api.createStockReceipt(intent);assert.deepEqual(calls[0],calls[1]);
  await api.confirmStockReceipt(ONE);await api.confirmStockReceipt(ONE);assert.deepEqual(calls[2],calls[3]);
  assert.deepEqual(calls[2],{name:'confirm_stock_receipt',args:{p_receipt_id:ONE}});
  await api.getStockReceipts({branchId:b1,search:'',status:'all',offset:25});
  assert.equal(calls[4].args.p_status,null);assert.equal(calls[4].args.p_offset,25);assert.equal(calls[4].args.p_branch_id,b1);
});

test('receipt login returns accept only internal list, creation and UUID detail routes',()=>{
  const service=load('services/admin-access.ts');
  for(const url of ['/admin/receipts','/admin/receipts/new','/admin/receipts/'+ONE]) assert.equal(service.adminReturnPath(url),url);
  for(const url of ['https://evil.test/admin/receipts','//evil.test/admin/receipts','/admin/receipts?next=https://evil.test','/admin/receipts/not-an-id'])
    assert.equal(service.adminReturnPath(url),'/admin');
});
