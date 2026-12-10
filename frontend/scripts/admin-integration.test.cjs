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
  return (await as(user, 'select to_jsonb(public.' + name + '(' + args + ')) as value', params))[0].value;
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
  for (const file of fs.readdirSync(directory).filter(name => /^\d\d_.*\.sql$/.test(name)).sort()) {
    if (file.startsWith('17_')) {
      await db.exec(fs.readFileSync(path.join(__dirname,'../../database/deploy/17_25_admin_workspace.sql'),'utf8'));
      break;
    }
    await db.exec(migration(file));
  }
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

const PRODUCT=U(89001),SKU=U(89002),ALT=U(89003);
let category,product,sequence=90000,pickup,printedOld,createdReceipt;
const key=()=>U(++sequence),evidence=[];
before(async()=>{
  await setupBase();
  category=(await rows("select category_id from public.products where code='AT001'"))[0].category_id;
});
const save=(p,variants=p.variants??[],uid=ADMIN,version=p.version??null)=>rpc(uid,'admin_save_product','$1::jsonb,$2::jsonb,$3::jsonb,$4',[JSON.stringify(p),JSON.stringify(variants),'[]',version]);
const inventory=(uid=M1,branch=null)=>rpc(uid,'get_admin_inventory','$1,100,0,$2',[branch,'INTEGRATION-AUDIT']);
const stock=async(branch=b1,sku=SKU)=>(await rows('select quantity,reserved_quantity from public.inventory where branch_id=$1 and variant_id=$2',[branch,sku]))[0]??{quantity:0,reserved_quantity:0};
async function check(label,quantity,reserved=0,branch=b1){
  assert.deepEqual(await stock(branch),{quantity,reserved_quantity:reserved});
  const page=await inventory(ADMIN,branch),line=page.items.find(i=>i.variant_id===SKU);
  assert.ok(line);assert.equal(line.quantity,quantity);assert.equal(line.reserved_quantity,reserved);
  assert.equal(line.sellable_quantity,line.sales_enabled?quantity-reserved:0);
  evidence.push({label,branch,quantity,reserved_quantity:reserved,sellable_quantity:line.sellable_quantity});
}
const receipt=(uid,branch,quantity,sku=SKU)=>rpc(uid,'create_stock_receipt','$1,$2::jsonb,$3,$4',[branch,JSON.stringify([{variant_id:sku,quantity}]),key(),'Nhập tích hợp']);
const operation=(uid,kind,delta,branch=b1)=>rpc(uid,'create_stock_operation','$1,$2,$3::jsonb,$4,$5',[branch,kind,JSON.stringify([{variant_id:SKU,delta}]),key(),'Kiểm tra tích hợp']);
const act=(uid,id,expected,target,request=key(),reason=null)=>rpc(uid,'transition_order','$1,$2,$3,$4,$5',[id,expected,target,request,reason]);
async function place(type='pickup',branch=b1,uid=CUSTOMER,cart=false){
  const result=await as(uid,'select * from public.'+(cart?'place_cart_order':'place_order')+
    "(p_items=>$1::jsonb,p_fulfillment_type=>$2,p_customer_name=>'Khách tích hợp',p_customer_phone=>'0900000001',p_idempotency_key=>$3,p_branch_id=>$4,p_delivery_address=>$5,p_voucher_code=>'CLOUD10')",
    [JSON.stringify([{variant_id:SKU,quantity:2}]),type,key(),type==='pickup'?branch:null,type==='delivery'?'123 Lê Lợi, Quận 1':null]);
  return result[0];
}
const manager=branch=>branch===b1?M1:M2;
test('Admin creates live catalog/SKUs; every branch starts at zero and no customer metadata grants admin access',async()=>{
  product=await save({id:PRODUCT,code:'INTEGRATION-AUDIT',name:'Áo tích hợp lúc mua',category_id:category,fit:'regular',base_price:120000,sale_price:100000,is_active:true},
    [{id:SKU,sku:'INTEGRATION-AUDIT-BLACK-M',color_code:'black',color_name:'Đen',size:'M',is_active:true},
     {id:ALT,sku:'INTEGRATION-AUDIT-BLACK-L',color_code:'black',color_name:'Đen',size:'L',is_active:true}]);
  assert.equal(product.version,1);assert.equal((await rows('select count(*)::int n from public.inventory where variant_id=$1',[SKU]))[0].n,0);
  const all=await inventory(ADMIN),own=await inventory(M1);
  assert.ok(all.items.length>own.items.length);assert.ok(own.items.every(i=>i.branch_id===b1));
  assert.ok(all.items.every(i=>i.quantity===0&&i.reserved_quantity===0&&i.sellable_quantity===0));
  assert.equal((await rows('select role from public.profiles where id=$1',[CUSTOMER]))[0].role,'customer');
  for(const uid of [M1,M2,CUSTOMER,MISSING,null])await assert.rejects(save(product,product.variants,uid),/FORBIDDEN|NOT_AUTHENTICATED|permission denied/);
  await check('new product has no stock',0);
});
test('draft/confirmed receiving, shopping cart, manual issue and adjustment agree on the same locked stock',async()=>{
  const created=await receipt(M1,b1,20);createdReceipt=created.receipt.id;
  await check('draft receipt does not add stock',0);
  await rpc(M1,'confirm_stock_receipt','$1',[createdReceipt]);await rpc(M1,'confirm_stock_receipt','$1',[createdReceipt]);
  await check('receipt confirmed twice adds only 20',20);
  await rpc(CUSTOMER,'add_to_cart','$1,2',[SKU]);pickup=await place('pickup',b1,CUSTOMER,true);
  assert.equal((await as(CUSTOMER,'select * from public.cart_items where variant_id=$1',[SKU])).length,0);
  assert.equal(pickup.subtotal_amount,200000);assert.equal(pickup.discount_amount,20000);assert.equal(pickup.total_amount,180000);
  await check('cart checkout reserves two',20,2);
  const blocked=await operation(M1,'issue',-19);
  await assert.rejects(rpc(M1,'confirm_stock_operation','$1',[blocked.document.id]),/INSUFFICIENT_FREE_STOCK/);
  await check('physical 20 does not permit issue 19 with holds 2',20,2);
  const issue=await operation(M1,'issue',-3);
  await rpc(M1,'confirm_stock_operation','$1',[issue.document.id]);await rpc(ADMIN,'confirm_stock_operation','$1',[issue.document.id]);
  await check('manual issue subtracts once and keeps holds',17,2);
  const adjust=await operation(M1,'adjustment',5);await rpc(M1,'confirm_stock_operation','$1',[adjust.document.id]);
  await check('positive adjustment keeps the existing order holds',22,2);
  const invalid=await operation(M1,'adjustment',-21);
  await assert.rejects(rpc(M1,'confirm_stock_operation','$1',[invalid.document.id]),/INSUFFICIENT_FREE_STOCK/);
  await check('negative adjustment cannot consume reserved units',22,2);
});
test('catalog price/SKU edits do not change an existing order; cancel releases holds without restoring physical stock twice',async()=>{
  printedOld=await rpc(M1,'get_order_print_document','$1',[pickup.order_id]);
  assert.equal(printedOld.items[0].unit_price,100000);assert.equal(printedOld.items[0].product_name,'Áo tích hợp lúc mua');
  product=await save({...product,name:'Áo đã đổi tên',base_price:250000,sale_price:200000},product.variants.map(v=>v.id===SKU?{...v,sku:'INTEGRATION-AUDIT-RENAMED-M',size:'XL'}:v));
  const after=await rpc(M1,'get_order_print_document','$1',[pickup.order_id]);
  assert.deepEqual(after.items,printedOld.items);assert.equal(after.total_amount,180000);
  const request=key();await act(M1,pickup.order_id,'pending','cancelled',request,'Khách yêu cầu hủy');await act(M1,pickup.order_id,'pending','cancelled',request,'Khách yêu cầu hủy');
  await check('cancel releases holds once without adding physical stock',22,0);
  const sale=await rpc(M1,'get_order_print_document','$1',[pickup.order_id]);assert.equal(sale.status,'cancelled');
  await assert.rejects(rpc(M1,'get_order_print_document',"$1,'receipt'",[pickup.order_id]),/RECEIPT_NOT_PAYABLE/);
});
test('existing held pickup still completes after discontinuation, while new buying/receiving are blocked and historical receipt stays valid',async()=>{
  const order=await place();await check('new order uses edited price and reserves two',22,2);
  assert.equal(order.total_amount,360000);
  const draft=await receipt(M1,b1,3);
  product=await save({...product,is_active:false},product.variants.map(v=>({...v,is_active:false})));
  await check('discontinuation stops sellability without erasing physical/held quantities',22,2);
  await assert.rejects(place(),/VARIANT_NOT_AVAILABLE|VARIANT_NOT_FOUND|INVALID_REQUEST/);
  await assert.rejects(rpc(M1,'confirm_stock_receipt','$1',[draft.receipt.id]),/INVALID_RECEIPT/);
  await act(M1,order.order_id,'pending','confirmed');await act(M1,order.order_id,'confirmed','ready_for_pickup');
  const request=key();await act(M1,order.order_id,'ready_for_pickup','completed',request);await act(M1,order.order_id,'ready_for_pickup','completed',request);
  await check('existing pickup completes and subtracts physical/holds once',20,0);
  const paid=await rpc(M1,'get_order_print_document',"$1,'receipt'",[order.order_id]);
  assert.equal(paid.total_amount,360000);assert.equal(paid.items[0].unit_price,200000);assert.equal(paid.payment_status,'paid');
  assert.equal((await rpc(M1,'get_stock_receipt','$1',[createdReceipt])).status,'confirmed');
  await assert.rejects(as(ADMIN,'delete from public.products where id=$1',[PRODUCT]),/permission denied/);
  product=await save({...product,is_active:true},product.variants.map(v=>({...v,is_active:true})));
});
test('delivery shipping/failure/success share the same quantity ledger, status history and correct payment receipts',async()=>{
  const fail=await place('delivery'),uid=manager(fail.branch_id),start=await stock(fail.branch_id);
  await act(uid,fail.order_id,'pending','confirmed');await act(uid,fail.order_id,'confirmed','shipping');
  assert.deepEqual(await stock(fail.branch_id),{quantity:start.quantity-2,reserved_quantity:start.reserved_quantity-2});
  const request=key();await act(uid,fail.order_id,'shipping','delivery_failed',request,'Khách không nhận hàng');await act(uid,fail.order_id,'shipping','delivery_failed',request,'Khách không nhận hàng');
  assert.deepEqual(await stock(fail.branch_id),{quantity:start.quantity,reserved_quantity:start.reserved_quantity-2});
  const done=await place('delivery'),staff=manager(done.branch_id);
  await act(staff,done.order_id,'pending','confirmed');await act(staff,done.order_id,'confirmed','shipping');
  const shipped=await stock(done.branch_id);await act(staff,done.order_id,'shipping','delivered');
  assert.deepEqual(await stock(done.branch_id),shipped);
  const doc=await rpc(staff,'get_order_print_document',"$1,'receipt'",[done.order_id]);
  assert.equal(doc.subtotal_amount,400000);assert.equal(doc.discount_amount,40000);assert.equal(doc.shipping_fee,30000);assert.equal(doc.total_amount,390000);
  assert.equal((await rpc(staff,'get_admin_order','$1',[done.order_id])).history.length,4);
  evidence.push({label:'delivery receipt uses latest purchased price, fee, discount',branch:done.branch_id,total:doc.total_amount,payment_status:doc.payment_status});
});
test('profile escalation, forged branch parameters, private helpers and raw writes cannot bypass the integrated workflows',async()=>{
  for(const uid of [M1,M2,CUSTOMER]){
    await assert.rejects(as(uid,"update public.profiles set role='admin' where id=$1",[uid]),/permission denied/);
    await assert.rejects(as(uid,'update public.profiles set branch_id=$1 where id=$2',[b2,uid]),/permission denied/);
    await assert.rejects(rpc(uid,'set_user_role',"$1,'admin'",[uid]),/FORBIDDEN/);
    await assert.rejects(as(uid,'update public.inventory set quantity=999 where variant_id=$1',[SKU]),/permission denied/);
    await assert.rejects(as(uid,'update public.order_items set unit_price=1 where order_id=$1',[pickup.order_id]),/permission denied/);
    await assert.rejects(rpc(uid,'_apply_order_status',"(select o from public.orders o where o.id=$1),'completed'",[pickup.order_id]),/permission denied/);
  }
  for(const name of ['get_admin_inventory','get_admin_orders','get_stock_receipts','get_stock_operations','get_admin_support_inbox'])
    await assert.rejects(rpc(M1,name,'$1',[b2]),/FORBIDDEN/);
  await assert.rejects(rpc(M2,'get_admin_order','$1',[pickup.order_id]),/ORDER_NOT_FOUND/);
  await assert.rejects(rpc(M2,'get_order_print_document','$1',[pickup.order_id]),/ORDER_NOT_FOUND/);
  await assert.rejects(rpc(M2,'get_stock_receipt','$1',[createdReceipt]),/RECEIPT_NOT_FOUND/);
  const issue=(await operation(M1,'issue',-1)).document;
  await assert.rejects(rpc(M2,'confirm_stock_operation','$1',[issue.id]),/STOCK_DOCUMENT_NOT_FOUND/);
  for(const uid of [null,CUSTOMER,MISSING])for(const name of ['get_admin_context','get_admin_dashboard','get_admin_inventory','get_admin_orders','get_stock_receipts','get_stock_operations','get_admin_support_inbox'])
    await assert.rejects(rpc(uid,name),/FORBIDDEN|NOT_AUTHENTICATED|permission denied/);
});
test('real role-assignment RPC immediately replaces scope across order, inventory, receiving and issue data',async()=>{
  await rpc(ADMIN,'set_user_role',"$1,'manager',$2",[M1,b2]);
  await assert.rejects(rpc(M1,'get_admin_order','$1',[pickup.order_id]),/ORDER_NOT_FOUND/);
  await assert.rejects(rpc(M1,'get_stock_receipt','$1',[createdReceipt]),/RECEIPT_NOT_FOUND/);
  assert.ok((await inventory(M1)).items.every(i=>i.branch_id===b2));
  assert.equal((await rpc(M1,'get_admin_orders')).items.some(i=>i.id===pickup.order_id),false);
  assert.equal((await rpc(M1,'get_stock_receipts')).items.some(i=>i.id===createdReceipt),false);
  await rpc(ADMIN,'set_user_role',"$1,'customer'",[M1]);
  await assert.rejects(inventory(M1),/FORBIDDEN/);
  await rpc(ADMIN,'set_user_role',"$1,'manager',$2",[M1,b1]);
  assert.ok((await inventory(M1)).items.every(i=>i.branch_id===b1));
});
test('multi-line failure leaves stock, documents and mutation history unchanged across modules',async()=>{
  const before=await stock(),draft=await rpc(M1,'create_stock_operation',"$1,'issue',$2::jsonb,$3,'Đối chiếu rollback'",[b1,JSON.stringify([{variant_id:SKU,delta:-1},{variant_id:ALT,delta:-1}]),key()]);
  await assert.rejects(rpc(M1,'confirm_stock_operation','$1',[draft.document.id]),/INSUFFICIENT_FREE_STOCK/);
  assert.deepEqual(await stock(),before);
  const doc=await rpc(M1,'get_stock_operation','$1',[draft.document.id]);assert.equal(doc.status,'draft');
  assert.ok(doc.items.every(i=>i.quantity_before===null&&i.quantity_after===null));
  assert.equal((await rows('select * from public.stock_operation_effects where operation_id=$1',[draft.document.id])).length,0);
  const original=await rpc(ADMIN,'get_admin_product','$1',[PRODUCT]);
  await assert.rejects(save({...original,base_price:1,sale_price:2}),/INVALID_PRICE/);
  assert.deepEqual(await rpc(ADMIN,'get_admin_product','$1',[PRODUCT]),original);assert.deepEqual(await stock(),before);
});

test('atomic deployment bundle preserves transactions and aborts if an unknown anonymous inventory policy remains',async()=>{
  const { createHash }=require('node:crypto');
  const bundle=fs.readFileSync(path.join(__dirname,'../../database/deploy/17_25_admin_workspace.sql'),'utf8');
  for(const file of fs.readdirSync(directory).filter(n=>/^(17|18|19|20|21|22|23|24|25)_.*\.sql$/.test(n))){
    const digest=createHash('sha256').update(fs.readFileSync(path.join(directory,file),'utf8').replace(/\r\n/g,'\n')).digest('hex');
    assert.ok(bundle.includes('-- Source: migrations/'+file+'\n-- SHA256 (LF): '+digest),file+' bundle source is current');
  }
  assert.equal((bundle.match(/^begin;$/gmi)??[]).length,1);
  assert.equal((bundle.match(/^commit;$/gmi)??[]).length,1);
  const before=await stock(),beforeProduct=await rpc(ADMIN,'get_admin_product','$1',[PRODUCT]);
  const beforePrint=await rpc(M1,'get_order_print_document',"$1,'sale'",[pickup.order_id]);
  const beforeHistory=await rows('select * from public.order_status_history order by id');
  await db.exec(bundle);
  assert.deepEqual(await stock(),before);
  assert.deepEqual(await rpc(ADMIN,'get_admin_product','$1',[PRODUCT]),beforeProduct);
  const afterPrint=await rpc(M1,'get_order_print_document',"$1,'sale'",[pickup.order_id]);
  delete beforePrint.generated_at;delete afterPrint.generated_at;
  assert.deepEqual(afterPrint,beforePrint);
  assert.deepEqual(await rows('select * from public.order_status_history order by id'),beforeHistory);
  await assert.rejects(as(null,'select * from public.inventory'),/permission denied/);
  await db.exec('create policy integration_unknown_public_inventory on public.inventory for select to anon using(true)');
  try {
    await assert.rejects(db.exec(bundle),/DEPLOY_POLICY_REVIEW/);
    await db.exec('rollback');
    assert.equal((await rows("select count(*)::integer n from pg_policies where policyname='integration_unknown_public_inventory'"))[0].n,1);
    assert.deepEqual(await stock(),before);
  } finally {
    await db.exec('rollback;drop policy if exists integration_unknown_public_inventory on public.inventory');
  }
  await assert.rejects(as(null,'select * from public.inventory'),/permission denied/);
  evidence.push({label:'deployment bundle replays without changing transactions; unsafe custom policy aborts upgrade',passed:true});
});

after(()=>{
  const out=path.join(__dirname,'../.expo/integration-qa');fs.mkdirSync(out,{recursive:true});
  fs.writeFileSync(path.join(out,'sql-stock-trace.json'),JSON.stringify({scope:'PGlite migrations 01-25, fixture data only',steps:evidence},null,2));
});
