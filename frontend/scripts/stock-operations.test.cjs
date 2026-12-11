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





const V1=U(8801),V2=U(8802),V3=U(8803),PRODUCT=U(8800);
let seq=20000;
const key=()=>U(++seq);
before(async()=>{
  await setupBase();
  const category=(await rows("select category_id from public.products where code='AT001'"))[0].category_id;
  await db.query("insert into public.products(id,code,name,category_id,fit,base_price,customer_group) values($1,'STKTEST','Hàng xuất điều chỉnh',$2,'regular',100000,'unisex')",[PRODUCT,category]);
  for(const [id,sku,size] of [[V1,'STKTEST-M','M'],[V2,'STKTEST-L','L'],[V3,'STKTEST-XL','XL']])
    await db.query("insert into public.product_variants(id,product_id,sku,color_code,color_name,size) values($1,$2,$3,'black','Đen',$4)",[id,PRODUCT,sku,size]);
  for(const branch of [b1,b2])for(const variant of [V1,V2])
    await db.query('insert into public.inventory(branch_id,variant_id,quantity,reserved_quantity) values($1,$2,100,6)',[branch,variant]);
});
const create=(uid=M1,kind='issue',items=[{variant_id:V1,delta:-5}],branch=b1,request=key(),reason='Hàng hỏng cần loại')=>
  rpc(uid,'create_stock_operation','$1,$2,$3::jsonb,$4,$5',[branch,kind,JSON.stringify(items),request,reason]);
const confirm=(uid,id)=>rpc(uid,'confirm_stock_operation','$1',[id]);
const detail=(uid,id)=>rpc(uid,'get_stock_operation','$1',[id]);
const stock=async(branch=b1,variant=V1)=>(await rows('select quantity,reserved_quantity from public.inventory where branch_id=$1 and variant_id=$2',[branch,variant]))[0]??null;
const effects=id=>rows('select * from public.stock_operation_effects where operation_id=$1 order by variant_id',[id]);
test('draft stores reason, SKU/actor snapshots and server time without changing stock or creating effects',async()=>{
  const before=await stock(),r=(await create()).document;
  assert.equal(r.kind,'issue');assert.equal(r.reason,'Hàng hỏng cần loại');assert.equal(r.status,'draft');
  assert.equal(r.created_by_name,'Manager 1');assert.equal(r.created_by_role,'manager');assert.ok(r.created_at);
  assert.equal(r.confirmed_at,null);assert.equal(r.items[0].delta,-5);assert.equal(r.items[0].sku,'STKTEST-M');
  assert.equal(r.items[0].quantity_before,null);assert.equal(r.items[0].quantity_after,null);
  assert.deepEqual(await stock(),before);assert.deepEqual(await effects(r.id),[]);
});
test('confirmed issue reduces stock once, preserves holds and permanently records before/after and confirmer',async()=>{
  const before=await stock(),r=(await create()).document,done=await confirm(ADMIN,r.id);
  assert.equal(done.repeated,false);assert.equal(done.document.status,'confirmed');assert.ok(done.document.confirmed_at);
  assert.equal(done.document.confirmed_by_name,'Admin');assert.equal(done.document.created_by_name,'Manager 1');
  const line=done.document.items[0];assert.equal(line.quantity_before,before.quantity);
  assert.equal(line.quantity_after,before.quantity-5);assert.equal(line.reserved_at_confirmation,before.reserved_quantity);
  for(const uid of [M1,ADMIN,M1]){
    const again=await confirm(uid,r.id);assert.equal(again.repeated,true);
    assert.equal(again.document.confirmed_at,done.document.confirmed_at);assert.equal(again.document.confirmed_by_name,'Admin');
  }
  assert.deepEqual(await stock(),{quantity:before.quantity-5,reserved_quantity:before.reserved_quantity});
  assert.equal((await effects(r.id)).length,1);
});
test('cannot issue held units even when physical stock is sufficient; exact unreserved quantity is allowed',async()=>{
  const before=await stock(),free=before.quantity-before.reserved_quantity;
  const tooMuch=(await create(M1,'issue',[{variant_id:V1,delta:-(free+1)}])).document;
  await assert.rejects(confirm(M1,tooMuch.id),/INSUFFICIENT_FREE_STOCK/);
  assert.equal((await detail(M1,tooMuch.id)).status,'draft');assert.deepEqual(await effects(tooMuch.id),[]);assert.deepEqual(await stock(),before);
  const exact=(await create(M1,'issue',[{variant_id:V1,delta:-free}])).document;
  await confirm(M1,exact.id);assert.deepEqual(await stock(),{quantity:before.reserved_quantity,reserved_quantity:before.reserved_quantity});
});
test('confirmation rechecks current reservations rather than the stock shown while creating a draft',async()=>{
  await db.query('update public.inventory set quantity=100,reserved_quantity=6 where branch_id=$1 and variant_id=$2',[b1,V1]);
  const r=(await create(M1,'issue',[{variant_id:V1,delta:-20}])).document;
  await db.query('update public.inventory set reserved_quantity=90 where branch_id=$1 and variant_id=$2',[b1,V1]);
  await assert.rejects(confirm(M1,r.id),/INSUFFICIENT_FREE_STOCK/);
  assert.deepEqual(await stock(),{quantity:100,reserved_quantity:90});
  await db.query('update public.inventory set reserved_quantity=6 where branch_id=$1 and variant_id=$2',[b1,V1]);
  await confirm(M1,r.id);assert.deepEqual(await stock(),{quantity:80,reserved_quantity:6});
});
test('signed adjustment supports increase/decrease and missing inventory, including discontinued physical goods',async()=>{
  const before=await stock(),before2=await stock(b1,V2);
  await db.query('update public.product_variants set is_active=false where id=$1',[V3]);
  const r=(await create(M1,'adjustment',[{variant_id:V1,delta:4},{variant_id:V2,delta:-3},{variant_id:V3,delta:7}],b1,key(),'Kiểm kê lệch số thực')).document;
  assert.equal(await stock(b1,V3),null);await confirm(M1,r.id);
  assert.deepEqual(await stock(),{quantity:before.quantity+4,reserved_quantity:before.reserved_quantity});
  assert.deepEqual(await stock(b1,V2),{quantity:before2.quantity-3,reserved_quantity:before2.reserved_quantity});
  assert.deepEqual(await stock(b1,V3),{quantity:7,reserved_quantity:0});
  const issue=(await create(M1,'issue',[{variant_id:V3,delta:-2}])).document;
  await confirm(M1,issue.id);assert.equal((await stock(b1,V3)).quantity,5);
  assert.equal((await effects(r.id)).length,3);
  await db.query('update public.product_variants set is_active=true where id=$1',[V3]);
});
test('negative adjustments cannot consume reserved stock or subtract from absent inventory',async()=>{
  const before=await stock(),r=(await create(M1,'adjustment',[{variant_id:V1,delta:-(before.quantity-before.reserved_quantity+1)}])).document;
  await assert.rejects(confirm(M1,r.id),/INSUFFICIENT_FREE_STOCK/);assert.deepEqual(await stock(),before);
  assert.equal(await stock(b2,V3),null);
  const missing=(await create(M2,'issue',[{variant_id:V3,delta:-1}],b2)).document;
  await assert.rejects(confirm(M2,missing.id),/INSUFFICIENT_FREE_STOCK/);assert.equal(await stock(b2,V3),null);
});
test('a later insufficient line rolls back earlier deductions and effects; a second competing document rechecks stock',async()=>{
  const a=await stock(),b=await stock(b1,V2);
  const r=(await create(M1,'issue',[{variant_id:V1,delta:-1},{variant_id:V2,delta:-(b.quantity-b.reserved_quantity+1)}])).document;
  await assert.rejects(confirm(M1,r.id),/INSUFFICIENT_FREE_STOCK/);
  assert.deepEqual(await stock(),a);assert.deepEqual(await stock(b1,V2),b);assert.deepEqual(await effects(r.id),[]);
  const delta=-(a.quantity-a.reserved_quantity),r1=(await create(M1,'issue',[{variant_id:V1,delta}])).document,
    r2=(await create(M1,'issue',[{variant_id:V1,delta}])).document;
  await confirm(M1,r1.id);await assert.rejects(confirm(ADMIN,r2.id),/INSUFFICIENT_FREE_STOCK/);
  assert.equal((await stock()).quantity,a.reserved_quantity);assert.deepEqual(await effects(r2.id),[]);
  await db.query('update public.inventory set quantity=100 where branch_id=$1 and variant_id=$2',[b1,V1]);
});
test('overflow in a later adjustment rolls back all changes and leaves no confirmation history',async()=>{
  const a=await stock(),b=await stock(b1,V2),r=(await create(M1,'adjustment',[{variant_id:V1,delta:3},{variant_id:V2,delta:2147483647}])).document;
  await assert.rejects(confirm(M1,r.id),/INVALID_STOCK_DOCUMENT/);
  assert.deepEqual(await stock(),a);assert.deepEqual(await stock(b1,V2),b);assert.deepEqual(await effects(r.id),[]);
  assert.equal((await detail(M1,r.id)).confirmed_at,null);
});
test('create retries preserve one document and reject reuse with different reason, branch, kind, actor or quantity',async()=>{
  const request=key(),items=[{variant_id:V1,delta:-2},{variant_id:V2,delta:-3}],first=await create(M1,'issue',items,b1,request,'  Hàng hỏng  ');
  const repeat=await create(M1,'issue',[...items].reverse(),b1,request,'Hàng hỏng');
  assert.equal(repeat.repeated,true);assert.equal(repeat.document.id,first.document.id);
  for(const [uid,kind,body,branch,reason] of [
    [M1,'issue',items,b1,'Lý do khác'],[ADMIN,'issue',items,b1,'Hàng hỏng'],[ADMIN,'issue',items,b2,'Hàng hỏng'],
    [M1,'adjustment',items,b1,'Hàng hỏng'],[M1,'issue',[{variant_id:V1,delta:-1}],b1,'Hàng hỏng']
  ])await assert.rejects(create(uid,kind,body,branch,request,reason),/STOCK_DOCUMENT_REQUEST_CONFLICT/);
  await confirm(M1,first.document.id);
  assert.equal((await create(M1,'issue',items,b1,request,'Hàng hỏng')).document.status,'confirmed');
});
test('reason and signed quantities are validated at the backend, with no partial document on invalid data',async()=>{
  const count=(await rows('select count(*)::int n from public.stock_operations'))[0].n;
  for(const reason of [null,'','  ','ab','x'.repeat(1001)])await assert.rejects(create(M1,'issue',undefined,b1,key(),reason),/INVALID_STOCK_DOCUMENT/);
  for(const [kind,items] of [['bad',[]],['issue',[]],['issue',null],['issue',{}],['issue',[{variant_id:V1,delta:2}]],
    ['issue',[{variant_id:V1,delta:0}]],['adjustment',[{variant_id:V1,delta:1.5}]],['adjustment',[{variant_id:V1,delta:'2'}]],
    ['adjustment',[{variant_id:V1,delta:-2147483648}]],['adjustment',[{variant_id:V1,delta:2147483648}]],
    ['issue',[{variant_id:V1,delta:-1},{variant_id:V1,delta:-2}]],['issue',[{variant_id:'bad',delta:-1}]],
    ['issue',[{variant_id:key(),delta:-1}]],['issue',Array(101).fill({variant_id:V1,delta:-1})]])
    await assert.rejects(create(M1,kind,items),/INVALID_STOCK_DOCUMENT/);
  await assert.rejects(create(M1,'issue',undefined,null),/INVALID_STOCK_DOCUMENT/);
  await assert.rejects(create(M1,'issue',undefined,b1,null),/INVALID_STOCK_DOCUMENT/);
  assert.equal((await rows('select count(*)::int n from public.stock_operations'))[0].n,count);
});
test('branch scope guards RPCs and raw document/items/effects RLS for all identities',async()=>{
  const own=(await create()).document,other=(await create(M2,'issue',undefined,b2)).document;await confirm(M2,other.id);
  await assert.rejects(create(M1,'issue',undefined,b2),/FORBIDDEN/);
  for(const name of ['get_stock_operation','confirm_stock_operation'])await assert.rejects(rpc(M1,name,'$1',[other.id]),/STOCK_DOCUMENT_NOT_FOUND/);
  for(const table of ['stock_operations','stock_operation_items','stock_operation_effects']) {
    const column=table==='stock_operations'?'id':'operation_id';
    assert.equal((await as(M1,'select * from public.'+table+' where '+column+'=$1',[other.id])).length,0);
    assert.equal((await as(M2,'select * from public.'+table+' where '+column+'=$1',[other.id])).length,1);
  }
  for(const uid of [CUSTOMER,MISSING,null])for(const [name,args,params] of [
    ['get_stock_operation','$1',[own.id]],['confirm_stock_operation','$1',[own.id]],['get_stock_operations','',[]],
    ['search_stock_operation_skus','$1',[b1]],['create_stock_operation','$1,$2,$3::jsonb,$4,$5',[b1,'issue',JSON.stringify([{variant_id:V1,delta:-1}]),key(),'Hàng hỏng']]
  ])await assert.rejects(rpc(uid,name,args,params),/FORBIDDEN|NOT_AUTHENTICATED|permission denied/);
  await assert.rejects(rpc(M1,'search_stock_operation_skus','$1',[b2]),/FORBIDDEN/);
  await assert.rejects(rpc(M1,'get_stock_operations','$1',[b2]),/FORBIDDEN/);
});
test('confirmed headers, lines and effects cannot be edited/deleted, and raw client inserts/truncation/helpers are denied',async()=>{
  const r=(await create()).document;await confirm(M1,r.id);const before=await stock(),audit=await detail(M1,r.id);
  for(const uid of [ADMIN,M1]) {
    for(const table of ['stock_operations','stock_operation_items','stock_operation_effects']) {
      const column=table==='stock_operations'?'id':'operation_id';
      await assert.rejects(as(uid,'delete from public.'+table+' where '+column+'=$1',[r.id]),/permission denied/);
      await assert.rejects(as(uid,'truncate public.'+table+' cascade'),/permission denied/);
    }
    await assert.rejects(as(uid,"update public.stock_operations set status='draft' where id=$1",[r.id]),/permission denied/);
    await assert.rejects(as(uid,'update public.stock_operation_items set delta=-100 where operation_id=$1',[r.id]),/permission denied/);
    await assert.rejects(as(uid,'insert into public.stock_operation_effects(operation_id,variant_id,quantity_before,quantity_after,reserved_quantity,delta) values($1,$2,5,4,0,-1)',[r.id,V2]),/permission denied/);
    await assert.rejects(rpc(uid,'_normalize_stock_changes',"'issue','[]'::jsonb"),/permission denied/);
  }
  for(const sql of ["update public.stock_operations set reason='fake' where id=$1","update public.stock_operations set status='draft' where id=$1",
    "delete from public.stock_operations where id=$1","update public.stock_operation_items set delta=-100 where operation_id=$1",
    "delete from public.stock_operation_items where operation_id=$1","update public.stock_operation_effects set quantity_before=999 where operation_id=$1",
    "delete from public.stock_operation_effects where operation_id=$1"])await assert.rejects(db.query(sql,[r.id]),/STOCK_DOCUMENT_READ_ONLY/);
  assert.deepEqual(await stock(),before);assert.deepEqual(await detail(M1,r.id),audit);
});
test('list filters/pagination and SKU balances respect scope; closed branches and changed assignments cannot mutate',async()=>{
  for(let i=0;i<27;i++)await create(M1,'adjustment',[{variant_id:V1,delta:1}],b1,key(),'PAGE-STOCK');
  await create(M2,'adjustment',[{variant_id:V1,delta:1}],b2,key(),'PAGE-STOCK');
  const page=await rpc(M1,'get_stock_operations',"p_search=>'PAGE-STOCK',p_kind=>'adjustment'");
  const next=await rpc(M1,'get_stock_operations',"p_search=>'PAGE-STOCK',p_offset=>25");
  assert.equal(page.total,27);assert.equal(page.items.length,25);assert.equal(next.items.length,2);
  assert.equal((await rpc(ADMIN,'get_stock_operations',"p_search=>'PAGE-STOCK'")).total,28);
  const r=page.items[0];await confirm(M1,r.id);
  assert.equal((await rpc(M1,'get_stock_operations',"p_search=>'PAGE-STOCK',p_status=>'confirmed'")).total,1);
  assert.equal((await rpc(M1,'get_stock_operations','p_search=>$1',[r.operation_code])).total,1);
  const sku=(await rpc(M1,'search_stock_operation_skus',"$1,'STKTEST-M'",[b1]))[0],s=await stock();
  assert.equal(sku.available_to_issue,s.quantity-s.reserved_quantity);assert.equal(sku.reserved_quantity,s.reserved_quantity);
  await assert.rejects(rpc(M1,'get_stock_operations',"p_kind=>'invalid'"),/INVALID_STOCK_DOCUMENT/);
  const draft=(await create()).document;await db.query('update public.branches set is_active=false where id=$1',[b1]);
  await assert.rejects(confirm(ADMIN,draft.id),/INVALID_STOCK_DOCUMENT/);await assert.rejects(confirm(M1,draft.id),/FORBIDDEN/);
  await db.query('update public.branches set is_active=true where id=$1',[b1]);
  await db.query('update public.profiles set branch_id=$1 where id=$2',[b2,M1]);
  await assert.rejects(confirm(M1,draft.id),/STOCK_DOCUMENT_NOT_FOUND/);
  await db.query("update public.profiles set role='customer' where id=$1",[M1]);await assert.rejects(confirm(M1,draft.id),/FORBIDDEN/);
  await db.query("update public.profiles set role='manager',branch_id=$1 where id=$2",[b1,M1]);
});
test('history snapshots and stock survive catalog/profile edits and migration reruns',async()=>{
  const r=(await create()).document;await confirm(M1,r.id);const before=await detail(M1,r.id),qty=await stock();
  await db.query("update public.profiles set full_name='Changed' where id=$1",[M1]);
  await db.query("update public.product_variants set sku='STKTEST-M-CHANGED' where id=$1",[V1]);
  await db.exec(migration('23_stock_operations.sql'));await db.exec(migration('23_stock_operations.sql'));
  assert.deepEqual(await detail(M1,r.id),before);assert.deepEqual(await stock(),qty);
  assert.equal((await confirm(ADMIN,r.id)).repeated,true);assert.deepEqual(await stock(),qty);
  await db.query("update public.profiles set full_name='Manager 1' where id=$1",[M1]);
  await db.query("update public.product_variants set sku='STKTEST-M' where id=$1",[V1]);
});

function load(relative,mocks={}) {
  const exports={},output=ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src',relative),'utf8'),
    {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  new Function('exports','require',output)(exports,name=>{assert.ok(name in mocks,'Unexpected import: '+name);return mocks[name];});return exports;
}
test('client converts positive issue amounts into negative deltas, validates signed adjustments and keeps a retry key',()=>{
  let count=0;const service=load('services/stock-operations.ts',{'../lib/uuid':{uuidv4:()=>{count++;return 'same-key';}}});
  const issue=service.createOperationIntent(b1,'issue',[{variant_id:V1,quantity:' 3 '}],'  Hàng lỗi  ');
  assert.deepEqual(issue.items,[{variant_id:V1,delta:-3}]);assert.equal(issue.reason,'Hàng lỗi');assert.equal(issue.requestId,'same-key');
  const adjust=service.createOperationIntent(b1,'adjustment',[{variant_id:V2,quantity:'-2'},{variant_id:V1,quantity:'+5'}],'Kiểm kê lệch');
  assert.deepEqual(adjust.items,[{variant_id:V1,delta:5},{variant_id:V2,delta:-2}]);assert.equal(count,2);
  for(const kind of ['issue','adjustment'])for(const quantity of ['','0','-0','1.5','1e3','2147483648','-2147483648','NaN'])
    assert.throws(()=>service.createOperationIntent(b1,kind,[{variant_id:V1,quantity}],'Kiểm kê lệch'),/Số lượng|Nhập số/);
  assert.throws(()=>service.createOperationIntent(b1,'issue',[{variant_id:V1,quantity:'-2'}],'Lý do'),/Số lượng/);
  assert.throws(()=>service.createOperationIntent(b1,'adjustment',[{variant_id:V1,quantity:'1'}],''),/lý do/);
  assert.throws(()=>service.createOperationIntent(null,'issue',[],''),/chi nhánh/);
  assert.throws(()=>service.createOperationIntent(b1,'issue',[{variant_id:V1,quantity:'1'},{variant_id:V1,quantity:'2'}],'Lý do'),/trùng/);
  assert.equal(service.signedQuantity(-5),'-5');assert.equal(service.signedQuantity(5),'+5');
});
test('API keeps signed payload/request UUID unchanged on retry and uses document ID for repeat confirmations',async()=>{
  const calls=[],client={rpc:async(name,args)=>{calls.push({name,args});return {data:{document:{id:ONE},repeated:false},error:null};}};
  const api=load('api/stockOperationsApi.ts',{'./client':{db:()=>client},'./errors':{unwrap:r=>r.data}});
  const intent={branchId:b1,kind:'issue',requestId:key(),reason:'Hàng hỏng',items:[{variant_id:V1,delta:-3}]};
  await api.createStockOperation(intent);await api.createStockOperation(intent);assert.deepEqual(calls[0],calls[1]);
  assert.equal(calls[0].args.p_items[0].delta,-3);assert.equal(calls[0].args.p_reason,'Hàng hỏng');
  await api.confirmStockOperation(ONE);await api.confirmStockOperation(ONE);assert.deepEqual(calls[2],calls[3]);
  assert.deepEqual(calls[2],{name:'confirm_stock_operation',args:{p_operation_id:ONE}});
  await api.getStockOperations({branchId:b1,search:'',status:'all',kind:'all',offset:25});
  assert.equal(calls[4].args.p_status,null);assert.equal(calls[4].args.p_kind,null);assert.equal(calls[4].args.p_offset,25);
  await api.searchOperationSkus(b1,'SKU');assert.equal(calls[5].args.p_branch_id,b1);
});
test('new document routes return safely after login; stock errors show a useful refusal without changing order messages',()=>{
  const access=load('services/admin-access.ts');
  for(const url of ['/admin/stock-operations','/admin/stock-operations/new','/admin/stock-operations/'+ONE])assert.equal(access.adminReturnPath(url),url);
  for(const url of ['https://evil.test/admin/stock-operations','//evil.test/admin/stock-operations','/admin/stock-operations/not-an-id','/admin/stock-operations?next=evil'])
    assert.equal(access.adminReturnPath(url),'/admin');
  const api=load('api/adminWorkspaceApi.ts',{'./client':{},'./errors':{},'../services/admin-access':access});
  assert.equal(api.adminErrorMessage(new Error('UNKNOWN: INSUFFICIENT_FREE_STOCK: SKU chỉ được giảm 2')),'SKU chỉ được giảm 2');
  assert.equal(api.adminErrorMessage(new Error('UNKNOWN: STOCK_DOCUMENT_NOT_FOUND')),'Không tìm thấy phiếu kho trong phạm vi của bạn.');
  assert.match(api.adminErrorMessage(new Error('ORDER_CONFLICT')),/Đơn đã đổi trạng thái/);
});
