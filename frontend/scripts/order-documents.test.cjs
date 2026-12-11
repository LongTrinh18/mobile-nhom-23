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





const PRODUCT=U(8600),SKU=U(8601);
let seq=30000;
const key=()=>U(++seq);
before(async()=>{
  await setupBase();
  const category=(await rows("select category_id from public.products where code='AT001'"))[0].category_id;
  await db.query("insert into public.products(id,code,name,category_id,fit,base_price,customer_group) values($1,'PRINTTEST','Áo giá lúc mua',$2,'regular',100000,'unisex')",[PRODUCT,category]);
  await db.query("insert into public.product_variants(id,product_id,sku,color_code,color_name,size) values($1,$2,'PRINTTEST-BLACK-M','black','Đen','M')",[SKU,PRODUCT]);
  for(const branch of [b1,b2])await db.query('insert into public.inventory(branch_id,variant_id,quantity) values($1,$2,100)',[branch,SKU]);
});
const documentFor=(uid,id,type='sale')=>rpc(uid,'get_order_print_document','$1,$2',[id,type]);
const staff=branch=>branch===b1?M1:M2;
async function placed(type='pickup',branch=b1) {
  const result=await as(CUSTOMER,"select * from public.place_order(p_items=>$1::jsonb,p_fulfillment_type=>$2,p_customer_name=>'Nguyễn An',p_customer_phone=>'0900000001',p_idempotency_key=>$3,p_branch_id=>$4,p_delivery_address=>$5,p_voucher_code=>'CLOUD10',p_note=>'Ghi chú nội bộ')",
    [JSON.stringify([{variant_id:SKU,quantity:2}]),type,key(),type==='pickup'?branch:null,type==='delivery'?'123 Lê Lợi, Quận 1':null]);
  return result[0];
}
async function complete(order) {
  const uid=staff(order.branch_id),act=(from,to)=>rpc(uid,'transition_order','$1,$2,$3,$4',[order.order_id,from,to,key()]);
  await act('pending','confirmed');
  if(order.fulfillment_type==='pickup'){await act('confirmed','ready_for_pickup');await act('ready_for_pickup','completed');}
  else{await act('confirmed','shipping');await act('shipping','delivered');}
}
test('sales documents use stored unit prices, discount, shipping and totals for pickup and delivery',async()=>{
  for(const type of ['pickup','delivery']){
    const order=await placed(type),doc=await documentFor(staff(order.branch_id),order.order_id);
    assert.equal(doc.document_type,'sale');assert.equal(doc.document_code,'PBH-'+order.order_code);
    assert.equal(doc.subtotal_amount,200000);assert.equal(doc.discount_amount,20000);assert.equal(doc.shipping_fee,type==='pickup'?0:30000);
    assert.equal(doc.total_amount,type==='pickup'?180000:210000);assert.equal(doc.voucher_code,'CLOUD10');
    assert.equal(doc.items[0].unit_price,100000);assert.equal(doc.items[0].line_total,200000);assert.equal(doc.items[0].quantity,2);
    assert.equal(doc.payment_method,'cod');assert.equal(doc.payment_status,'unpaid');assert.equal(doc.fulfillment_type,type);
    assert.equal(doc.delivery_address,type==='delivery'?'123 Lê Lợi, Quận 1':null);
    assert.equal(doc.currency,'VND');assert.ok(doc.generated_at);assert.equal(doc.customer_name,'Nguyễn An');
    assert.equal(doc.history,undefined);assert.equal(doc.note,undefined);assert.equal(doc.user_id,undefined);assert.equal(doc.allowed_transitions,undefined);
  }
});
test('catalog price/name/SKU changes and discontinuation never replace purchase snapshots on printed documents',async()=>{
  const order=await placed(),first=await documentFor(M1,order.order_id);
  await db.query("update public.products set base_price=999999,name='Tên mới',is_active=false where id=$1",[PRODUCT]);
  await db.query("update public.product_variants set sku='PRINTTEST-CHANGED',color_name='Màu mới',size='XL',is_active=false where id=$1",[SKU]);
  const printed=await documentFor(M1,order.order_id);
  assert.deepEqual(printed.items,first.items);assert.equal(printed.total_amount,first.total_amount);assert.equal(printed.items[0].unit_price,100000);
  await db.query("update public.products set base_price=100000,name='Áo giá lúc mua',is_active=true where id=$1",[PRODUCT]);
  await db.query("update public.product_variants set sku='PRINTTEST-BLACK-M',color_name='Đen',size='M',is_active=true where id=$1",[SKU]);
});
test('receipt means actual recorded payment: unpaid or unfinished orders cannot produce a payment receipt',async()=>{
  for(const type of ['pickup','delivery']){
    const order=await placed(type),uid=staff(order.branch_id);
    await assert.rejects(documentFor(uid,order.order_id,'receipt'),/RECEIPT_NOT_PAYABLE/);
    assert.equal((await documentFor(uid,order.order_id)).payment_status,'unpaid');
    await complete(order);
    const receipt=await documentFor(uid,order.order_id,'receipt');
    assert.equal(receipt.document_code,'BN-'+order.order_code);assert.equal(receipt.payment_status,'paid');
    assert.equal(receipt.status,type==='pickup'?'completed':'delivered');assert.ok(receipt.completed_at);
  }
  const weird=await placed();
  await db.query("update public.orders set payment_status='paid' where id=$1",[weird.order_id]);
  await assert.rejects(documentFor(M1,weird.order_id,'receipt'),/RECEIPT_NOT_PAYABLE/);
});
test('print RPC checks branch role before document/payment information and rejects unauthorized identities',async()=>{
  const other=await placed('pickup',b2);
  await assert.rejects(documentFor(M1,other.order_id),/ORDER_NOT_FOUND/);
  await assert.rejects(documentFor(M1,other.order_id,'receipt'),/ORDER_NOT_FOUND/);
  await assert.rejects(documentFor(M1,STAFF_OWN_OTHER),/ORDER_NOT_FOUND/);
  assert.equal((await documentFor(ADMIN,other.order_id)).branch_id,undefined);
  assert.equal((await documentFor(M2,other.order_id)).order_id,other.order_id);
  for(const uid of [CUSTOMER,MISSING,null])await assert.rejects(documentFor(uid,ONE),/FORBIDDEN|NOT_AUTHENTICATED|permission denied/);
  await assert.rejects(documentFor(ADMIN,key()),/ORDER_NOT_FOUND/);
});
test('empty or inconsistent line prices are blocked instead of silently adjusting the order totals',async()=>{
  await assert.rejects(documentFor(ADMIN,TWO),/ORDER_DOCUMENT_INCONSISTENT/);
  await db.query('update public.order_items set unit_price=149001 where order_id=$1',[ONE]);
  await assert.rejects(documentFor(M1,ONE),/ORDER_DOCUMENT_INCONSISTENT/);
  await db.query('update public.order_items set unit_price=149000 where order_id=$1',[ONE]);
  await assert.rejects(documentFor(M1,ONE,'invoice'),/INVALID_ORDER_DOCUMENT/);
  await assert.rejects(documentFor(M1,ONE,null),/INVALID_ORDER_DOCUMENT/);
  assert.equal((await documentFor(M1,ONE)).total_amount,149000);
});
test('printing/reprinting and migration reruns do not change orders, payment, stock, status history or notifications',async()=>{
  const order=await placed();await complete(order);
  async function snapshot(){
    return {
      order:await rows('select * from public.orders where id=$1',[order.order_id]),
      items:await rows('select * from public.order_items where order_id=$1 order by id',[order.order_id]),
      stock:await rows('select * from public.inventory where variant_id=$1 order by branch_id',[SKU]),
      history:await rows('select * from public.order_status_history where order_id=$1 order by created_at,id',[order.order_id]),
      notifications:await rows('select * from public.notifications where order_id=$1 order by id',[order.order_id])
    };
  }
  const before=await snapshot();
  for(let i=0;i<3;i++){await documentFor(M1,order.order_id);await documentFor(M1,order.order_id,'receipt');}
  await db.exec(migration('24_order_print_documents.sql'));await db.exec(migration('24_order_print_documents.sql'));
  await documentFor(M1,order.order_id,'receipt');
  assert.deepEqual(await snapshot(),before);
});
test('branch closure, reassignment and role revocation apply to the next print request with the same identity',async()=>{
  const order=await placed();
  await db.query('update public.branches set is_active=false where id=$1',[b1]);
  await assert.rejects(documentFor(M1,order.order_id),/FORBIDDEN/);
  assert.equal((await documentFor(ADMIN,order.order_id)).order_id,order.order_id);
  await db.query('update public.branches set is_active=true where id=$1',[b1]);
  await db.query('update public.profiles set branch_id=$1 where id=$2',[b2,M1]);
  await assert.rejects(documentFor(M1,order.order_id),/ORDER_NOT_FOUND/);
  await db.query("update public.profiles set role='customer' where id=$1",[M1]);await assert.rejects(documentFor(M1,order.order_id),/FORBIDDEN/);
  await db.query("update public.profiles set role='manager',branch_id=$1 where id=$2",[b1,M1]);
});

function load(relative,mocks={}) {
  const exports={},output=ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src',relative),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  new Function('exports','require',output)(exports,name=>{assert.ok(name in mocks,'Unexpected import: '+name);return mocks[name];});return exports;
}
const service=()=>load('services/order-documents.ts',{'./admin-orders':{orderDate:v=>v?'UTC+7 '+v:'—'}});
async function sample(){const order=await placed();return documentFor(M1,order.order_id);}
test('client refuses wrong amounts, missing fields, unsupported methods/status and fake paid receipts',async()=>{
  const api=service(),good=await sample();
  assert.equal(api.validateOrderPrintDocument(good),good);
  for(const patch of [{total_amount:1},{subtotal_amount:1},{discount_amount:-1},{discount_amount:999999},
    {shipping_fee:30000,total_amount:210000},{payment_method:'unknown'},{payment_status:'pending'},{currency:'USD'},
    {status:'__proto__'},{created_at:'bad'},{items:[]},{branch_name:''},{document_type:'invoice'}])
    assert.throws(()=>api.validateOrderPrintDocument({...good,...patch}),/ORDER_DOCUMENT_INCONSISTENT/);
  for(const patch of [{quantity:0},{quantity:1.5},{unit_price:NaN},{unit_price:-1},{line_total:1},{sku:''}])
    assert.throws(()=>api.validateOrderPrintDocument({...good,items:[{...good.items[0],...patch}]}),/ORDER_DOCUMENT_INCONSISTENT/);
  assert.throws(()=>api.validateOrderPrintDocument({...good,document_type:'receipt'}),/RECEIPT_NOT_PAYABLE/);
  const twice={...good,subtotal_amount:400000,total_amount:380000,items:[good.items[0],good.items[0]]};
  assert.throws(()=>api.validateOrderPrintDocument(twice),/ORDER_DOCUMENT_INCONSISTENT/);
});
test('all customer/catalog/title/voucher text is escaped and printable HTML has no executable scripts or external assets',async()=>{
  const api=service(),d=await sample(),attack='</title><img src=x onerror="alert(1)"><script>parent.evil=1</script>&';
  d.customer_name=attack;d.branch_address=attack;d.document_code=attack;d.voucher_code=attack;d.items[0].product_name=attack;
  const html=api.renderOrderDocumentHtml(d);
  assert.ok(html.includes('&lt;script&gt;parent.evil=1&lt;/script&gt;'));assert.ok(html.includes('&amp;'));
  assert.ok(!/<script|<img|<link|<base|<form|<iframe/i.test(html));assert.ok(!html.includes(attack));
  assert.ok(html.includes('Content-Security-Policy'));assert.ok(!html.includes('https://'));assert.ok(!html.includes('Ghi chú nội bộ'));
});
test('sale and paid receipt HTML show correct shipping/discount/payment/fulfillment and no false receipt for unpaid orders',async()=>{
  const api=service(),pickup=await sample(),sale=api.renderOrderDocumentHtml(pickup);
  for(const text of ['Phiếu bán hàng','Đơn giá lúc mua','100.000 đ','200.000 đ','20.000 đ','180.000 đ','Nhận tại cửa hàng','Chưa thanh toán','Không phải hóa đơn điện tử.'])
    assert.ok(sale.includes(text),text);
  assert.ok(!sale.includes('Đã nhận thanh toán:'));
  const order=await placed('delivery');await complete(order);const receipt=await documentFor(staff(order.branch_id),order.order_id,'receipt');
  const printed=api.renderOrderDocumentHtml(receipt);
  for(const text of ['Biên nhận thanh toán','Giao hàng tận nơi','123 Lê Lợi, Quận 1','30.000 đ','210.000 đ','Đã nhận thanh toán:','Thanh toán khi nhận hàng (COD)'])
    assert.ok(printed.includes(text),text);
});
test('A4 multipage output keeps every item, repeatable column headings and non-splitting totals',async()=>{
  const api=service(),d=await sample();d.items=Array.from({length:65},(_,index)=>({...d.items[0],id:'line-'+index,product_name:'Hàng '+index,quantity:1,unit_price:1000,line_total:1000}));
  Object.assign(d,{subtotal_amount:65000,discount_amount:5000,total_amount:60000});
  const html=api.renderOrderDocumentHtml(d);
  assert.ok(html.includes('Hàng 64'));assert.equal((html.match(/<tr>/g)||[]).length,66);
  assert.ok(html.includes('@page{size:A4 portrait'));assert.ok(html.includes('table-header-group'));assert.ok(html.includes('break-inside:avoid'));
  assert.ok(html.includes('60.000 đ'));assert.ok(!html.includes('Infinity'));assert.ok(!html.includes('NaN'));
});
test('API always refetches scoped document before printing; internal UUID print routes remain allowlisted after login',async()=>{
  const good=await sample(),calls=[],realService=service();
  const api=load('api/orderDocumentsApi.ts',{'./client':{db:()=>({rpc:async(name,args)=>{calls.push({name,args});return {data:good,error:null};}})},'./errors':{unwrap:r=>r.data},'../services/order-documents':realService});
  await api.getOrderPrintDocument(good.order_id,'sale');await api.getOrderPrintDocument(good.order_id,'sale');
  assert.equal(calls.length,2);assert.deepEqual(calls[0],{name:'get_order_print_document',args:{p_order_id:good.order_id,p_document_type:'sale'}});
  const access=load('services/admin-access.ts'),path='/admin/orders/'+ONE+'/print';
  assert.equal(access.adminReturnPath(path),path);
  for(const url of ['https://evil.test'+path,path+'?next=evil','/admin/orders/../../print','/admin/orders/not-an-id/print',path+'/extra'])
    assert.equal(access.adminReturnPath(url),'/admin');
});
