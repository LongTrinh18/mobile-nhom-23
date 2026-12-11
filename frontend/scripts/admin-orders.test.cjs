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
before(async () => { await setupBase(); await setupOrderFixtures(); });
after(async () => db.close());



const PRODUCT=U(9600), SKU=U(9601);
let sequence=9700;
async function setupOrderFixtures() {
  const category=(await rows("select category_id from public.products where code='AT001'"))[0].category_id;
  await db.query("insert into public.products(id,code,name,category_id,fit,base_price,customer_group) values($1,'ORDTEST','Sản phẩm xử lý đơn',$2,'regular',100000,'unisex')",[PRODUCT,category]);
  await db.query("insert into public.product_variants(id,product_id,sku,color_code,color_name,size) values($1,$2,'ORDTEST-BLACK-M','black','Đen','M')",[SKU,PRODUCT]);
  for(const branch of [b1,b2]) await db.query('insert into public.inventory(branch_id,variant_id,quantity) values($1,$2,100)',[branch,SKU]);
}
const key=()=>U(++sequence);
const detail=(uid,id)=>rpc(uid,'get_admin_order','$1',[id]);
const act=(uid,id,expected,target,request=key(),reason=null)=>rpc(uid,'transition_order','$1,$2,$3,$4,$5',[id,expected,target,request,reason]);
const history=id=>rows('select * from public.order_status_history where order_id=$1 order by created_at,id',[id]);
const stock=branch=>rows('select quantity,reserved_quantity from public.inventory where branch_id=$1 and variant_id=$2',[branch,SKU]).then(r=>r[0]);
async function emptyOrder(type='pickup',status='pending',branch=b1,user=CUSTOMER) {
  const id=key();
  await db.query("insert into public.orders(id,order_code,user_id,branch_id,status,fulfillment_type,delivery_address,total_amount,subtotal_amount,customer_name,customer_phone) values($1,$2,$3,$4,$5,$6,$7,100000,100000,'Người nhận thử','0912009999')",
    [id,'ORDTEST-'+id.slice(-6),user,branch,status,type,type==='delivery'?'1 Lê Lợi':null]);
  return id;
}
async function placed(type='pickup',quantity=2,branch=b1) {
  const result=await as(CUSTOMER,"select * from public.place_order(p_items=>$1::jsonb,p_fulfillment_type=>$2,p_customer_name=>'Khách xử lý',p_customer_phone=>'0912008888',p_idempotency_key=>$3::uuid,p_branch_id=>$4::uuid,p_delivery_address=>$5)",
    [JSON.stringify([{variant_id:SKU,quantity}]),type,key(),type==='pickup'?branch:null,type==='delivery'?'1 Lê Lợi':null]);
  return result[0];
}
const manager=branch=>branch===b1?M1:M2;

test('every staff transition follows the pickup/delivery graph, including terminal and cross-fulfillment states',async()=>{
  const statuses=['pending','confirmed','ready_for_pickup','completed','shipping','delivered','delivery_failed','cancelled','expired'];
  const allowed={pickup:{pending:['confirmed','cancelled'],confirmed:['ready_for_pickup','cancelled'],ready_for_pickup:['completed','cancelled']},
    delivery:{pending:['confirmed','cancelled'],confirmed:['shipping','cancelled'],shipping:['delivered','delivery_failed']}};
  for(const type of ['pickup','delivery']) {
    const from=statuses.filter(s=>type==='pickup'?!['shipping','delivered','delivery_failed'].includes(s):!['ready_for_pickup','completed','expired'].includes(s));
    for(const previous of from) for(const next of statuses) {
      const id=await emptyOrder(type,previous), before=(await history(id)).length;
      if((allowed[type][previous]??[]).includes(next)) {
        const result=await act(M1,id,previous,next,key(),['cancelled','delivery_failed'].includes(next)?'Lý do kiểm thử':null);
        assert.equal(result.order.status,next); assert.equal((await history(id)).length,before+1);
        assert.deepEqual(result.order.allowed_transitions,allowed[type][next]??[]);
      } else {
        await assert.rejects(act(M1,id,previous,next,key(),['cancelled','delivery_failed'].includes(next)?'Lý do kiểm thử':null),/INVALID_TRANSITION/);
        assert.equal((await detail(M1,id)).status,previous); assert.equal((await history(id)).length,before);
      }
    }
  }
});
test('pickup processing deducts held/physical stock once and completes COD with full history',async()=>{
  const before=await stock(b1), order=await placed(), id=order.order_id;
  assert.deepEqual(await stock(b1),{quantity:before.quantity,reserved_quantity:before.reserved_quantity+2});
  await act(M1,id,'pending','confirmed'); const ready=await act(M1,id,'confirmed','ready_for_pickup');
  assert.ok(new Date(ready.order.pickup_deadline)>new Date(ready.order.created_at));
  const request=key(), done=await act(M1,id,'ready_for_pickup','completed',request);
  assert.equal(done.order.payment_status,'paid'); assert.ok(done.order.completed_at);
  assert.deepEqual(await stock(b1),{quantity:before.quantity-2,reserved_quantity:before.reserved_quantity});
  const again=await act(M1,id,'ready_for_pickup','completed',request);
  assert.equal(again.repeated,true); assert.equal((await history(id)).length,4);
  assert.deepEqual(await stock(b1),{quantity:before.quantity-2,reserved_quantity:before.reserved_quantity});
  assert.deepEqual((await history(id)).map(e=>e.to_status),['pending','confirmed','ready_for_pickup','completed']);
});
test('delivery exports stock at shipping, refunds it once on failure, and keeps the reason/actor',async()=>{
  const order=await placed('delivery'), id=order.order_id, uid=manager(order.branch_id), before=await stock(order.branch_id);
  await act(uid,id,'pending','confirmed');
  await act(uid,id,'confirmed','shipping');
  const shipped=await stock(order.branch_id);
  assert.deepEqual(shipped,{quantity:before.quantity-2,reserved_quantity:before.reserved_quantity-2});
  const request=key(), failure=await act(uid,id,'shipping','delivery_failed',request,'Không liên hệ được khách');
  assert.equal(failure.order.payment_status,'unpaid');
  assert.deepEqual(await stock(order.branch_id),{quantity:before.quantity,reserved_quantity:before.reserved_quantity-2});
  assert.equal((await act(uid,id,'shipping','delivery_failed',request,'Không liên hệ được khách')).repeated,true);
  assert.deepEqual(await stock(order.branch_id),{quantity:before.quantity,reserved_quantity:before.reserved_quantity-2});
  const events=await history(id), last=events.at(-1);
  assert.equal(last.reason,'Không liên hệ được khách'); assert.equal(last.actor_id,uid); assert.equal(last.actor_role,'manager');
  assert.equal(last.request_id,request); assert.equal(last.source,'user');
});
test('successful delivery changes COD to paid without a second stock deduction',async()=>{
  const order=await placed('delivery',1), id=order.order_id, uid=manager(order.branch_id);
  await act(uid,id,'pending','confirmed'); await act(uid,id,'confirmed','shipping');
  const shipped=await stock(order.branch_id), result=await act(uid,id,'shipping','delivered');
  assert.equal(result.order.payment_status,'paid'); assert.ok(result.order.shipped_at); assert.ok(result.order.completed_at);
  assert.deepEqual(await stock(order.branch_id),shipped);
});
test('cancellation releases holds only; a reason is required on the staff workflow',async()=>{
  const before=await stock(b1), order=await placed(), id=order.order_id;
  await assert.rejects(act(M1,id,'pending','cancelled',key(),''),/INVALID_REQUEST/);
  await assert.rejects(act(M1,id,'pending','cancelled',key(),'x'.repeat(1001)),/INVALID_REQUEST/);
  const request=key(), result=await act(M1,id,'pending','cancelled',request,'Khách đổi ý');
  assert.equal(result.order.status,'cancelled'); assert.deepEqual(await stock(b1),before);
  assert.equal((await history(id)).at(-1).reason,'Khách đổi ý');
  assert.equal((await act(M1,id,'pending','cancelled',request,'Khách đổi ý')).repeated,true);
  assert.deepEqual(await stock(b1),before);
});
test('stale operators cannot advance the wrong state; same request retries return current data and reject altered content',async()=>{
  const id=await emptyOrder(), request=key();
  await act(M1,id,'pending','confirmed',request);
  await assert.rejects(act(ADMIN,id,'pending','cancelled',key(),'Đổi thao tác'),/ORDER_CONFLICT/);
  await act(ADMIN,id,'confirmed','ready_for_pickup');
  assert.equal((await act(M1,id,'pending','confirmed',request)).order.status,'ready_for_pickup');
  await assert.rejects(act(M1,id,'pending','cancelled',request,'Đổi thao tác'),/REQUEST_CONFLICT/);
  await assert.rejects(act(ADMIN,id,'pending','confirmed',request),/REQUEST_CONFLICT/);
  assert.equal((await history(id)).length,3);
});
test('branch scope guards list/detail/transitions/history, even for staff-owned orders outside their branch',async()=>{
  const id=await emptyOrder('pickup','pending',b2), ownOutside=await emptyOrder('pickup','pending',b2,M1);
  for(const target of [id,ownOutside]) {
    await assert.rejects(detail(M1,target),/ORDER_NOT_FOUND/);
    await assert.rejects(act(M1,target,'pending','confirmed'),/ORDER_NOT_FOUND/);
    await assert.rejects(rpc(M1,'update_order_status',"$1,'confirmed'",[target]),/ORDER_NOT_FOUND/);
    assert.equal((await as(M1,'select * from public.order_status_history where order_id=$1',[target])).length,0);
  }
  for(const uid of [null,CUSTOMER,MISSING]) await assert.rejects(act(uid,id,'pending','confirmed'),e=>e.code==='42501');
  assert.equal((await as(CUSTOMER,'select * from public.order_status_history')).length,0);
  assert.ok((await as(M1,'select branch_id from public.order_status_history')).every(e=>e.branch_id===b1));
  await assert.rejects(as(ADMIN,"update public.orders set status='confirmed' where id=$1",[id]),/permission denied/);
  await assert.rejects(as(M1,"select public._staff_order_transitions('pickup','pending')"),/permission denied/);
  assert.equal((await act(ADMIN,id,'pending','confirmed')).order.branch_id,b2);
  const reassigned=await emptyOrder('pickup','pending',b1);
  await db.query('update public.orders set branch_id=$1 where id=$2',[b2,reassigned]);
  assert.equal((await as(M1,'select * from public.order_status_history where order_id=$1',[reassigned])).length,0);
  assert.equal((await as(M2,'select * from public.order_status_history where order_id=$1',[reassigned])).length,1);
  await assert.rejects(detail(M1,reassigned),/ORDER_NOT_FOUND/);
  assert.equal((await detail(M2,reassigned)).history.length,1);
});
test('history is append-only, preserves actor names and is not writable through raw REST permissions',async()=>{
  const id=await emptyOrder(), result=await act(M1,id,'pending','confirmed');
  const event=result.order.history.at(-1), row=(await history(id)).at(-1);
  await db.query("update public.profiles set full_name='Tên mới' where id=$1",[M1]);
  assert.equal((await detail(ADMIN,id)).history.at(-1).actor_name,event.actor_name);
  await db.query("update public.profiles set full_name='Manager 1' where id=$1",[M1]);
  for(const uid of [ADMIN,M1,CUSTOMER]) {
    await assert.rejects(as(uid,'delete from public.order_status_history where order_id=$1',[id]),/permission denied/);
    await assert.rejects(as(uid,"update public.order_status_history set reason='Sửa' where order_id=$1",[id]),/permission denied/);
  }
  await assert.rejects(rows("update public.order_status_history set reason='Sửa' where id=$1",[row.id]),/HISTORY_READ_ONLY/);
  await assert.rejects(rows('delete from public.order_status_history where id=$1',[row.id]),/HISTORY_READ_ONLY/);
});
test('legacy customer cancellation is still allowed and audited without a stale staff request context',async()=>{
  const order=await placed(), id=order.order_id, request=key();
  await act(M1,id,'pending','confirmed',request);
  await rpc(CUSTOMER,'update_order_status',"$1,'cancelled','Khách tự hủy'",[id]);
  const last=(await history(id)).at(-1);
  assert.equal(last.actor_id,CUSTOMER); assert.equal(last.actor_role,'customer'); assert.equal(last.reason,'Khách tự hủy'); assert.equal(last.request_id,null);
  assert.equal((await history(id)).filter(e=>e.request_id===request).length,1);
});
test('scheduled expiration/cancellation is audited as system and restores held stock',async()=>{
  let order=await placed(), id=order.order_id, held=await stock(b1);
  await db.query("update public.orders set created_at=now()-interval '25 hours' where id=$1",[id]);
  await db.exec('select public.cancel_stale_pending_orders()');
  assert.equal((await detail(ADMIN,id)).status,'cancelled');
  assert.equal((await history(id)).at(-1).source,'system'); assert.equal((await history(id)).at(-1).actor_id,null);
  assert.deepEqual(await stock(b1),{quantity:held.quantity,reserved_quantity:held.reserved_quantity-2});
  order=await placed(); id=order.order_id;
  await act(M1,id,'pending','confirmed'); await act(M1,id,'confirmed','ready_for_pickup');
  held=await stock(b1);
  await db.query("update public.orders set pickup_deadline=now()-interval '1 hour' where id=$1",[id]);
  await db.exec('select public.expire_overdue_orders()');
  assert.equal((await detail(ADMIN,id)).status,'expired');
  assert.equal((await history(id)).at(-1).source,'system');
  assert.deepEqual(await stock(b1),{quantity:held.quantity,reserved_quantity:held.reserved_quantity-2});
});
test('search and fulfillment/status filters paginate only the authorized set',async()=>{
  const list=async(uid,branch=null,status=null,search='ORDTEST',type=null,limit=25,offset=0)=>rpc(uid,'get_admin_orders','$1,$2,$3,$4,$5,$6',[branch,limit,offset,status,search,type]);
  const first=await list(ADMIN), second=await list(ADMIN,null,null,'ORDTEST',null,25,25);
  assert.equal(first.items.length,25); assert.ok(first.total>100);
  assert.notEqual(first.items[0].id,second.items[0].id);
  const delivery=await list(M1,null,'shipping','ORDTEST','delivery',100);
  assert.ok(delivery.items.length); assert.ok(delivery.items.every(o=>o.branch_id===b1&&o.fulfillment_type==='delivery'&&o.status==='shipping'));
  assert.ok((await list(M1,null,null,'0912009999')).items.length);
  assert.ok((await list(M1,null,null,'Người nhận thử')).items.length);
  assert.equal((await list(M1,null,null,'%')).total,0);
  await assert.rejects(list(M1,b2),e=>e.code==='42501');
  await assert.rejects(list(ADMIN,null,null,'ORDTEST','invalid'),/INVALID_REQUEST/);
  const old=await rpc(ADMIN,'get_admin_orders','null,1,0,null,$1',['ORDTEST']); assert.equal(old.items.length,1);
});
test('reassignment/revocation takes effect immediately; legacy baseline and migration reruns are truthful and non-mutating',async()=>{
  const id=await emptyOrder('pickup','pending',b1);
  await db.query('update public.profiles set branch_id=$1 where id=$2',[b2,M1]);
  await assert.rejects(act(M1,id,'pending','confirmed'),/ORDER_NOT_FOUND/);
  await db.query("update public.profiles set role='customer',branch_id=null where id=$1",[M1]);
  await assert.rejects(act(M1,id,'pending','confirmed'),e=>e.code==='42501');
  await db.query("update public.profiles set role='manager',branch_id=$1 where id=$2",[b1,M1]);
  await db.exec('drop trigger orders_record_history on public.orders');
  const legacy=await emptyOrder('pickup','confirmed');
  const snapshot=await rows('select quantity,reserved_quantity from public.inventory order by id');
  await db.exec(migration('21_order_processing.sql')); await db.exec(migration('21_order_processing.sql'));
  const events=await history(legacy);
  assert.equal(events.length,1); assert.equal(events[0].source,'baseline'); assert.equal(events[0].from_status,null); assert.equal(events[0].to_status,'confirmed');
  assert.deepEqual(await rows('select quantity,reserved_quantity from public.inventory order by id'),snapshot);
  assert.equal((await rows("select count(*)::int n from pg_proc where proname='get_admin_orders' and pronamespace='public'::regnamespace"))[0].n,1);
});
function load(relative,mocks={}) {
  const exports={}, output=ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src',relative),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  new Function('require','exports',output)(name=>{assert.ok(Object.hasOwn(mocks,name),'Unexpected import '+name);return mocks[name]},exports); return exports;
}
test('client generates one intent, validates reasons and separates conflicts, permission failures and uncertain outcomes',()=>{
  const service=load('services/admin-orders.ts',{'../lib/uuid':{uuidv4:()=>U(99999)}});
  assert.throws(()=>service.createOrderIntent(ONE,'pending','cancelled',' '),/lý do/);
  const intent=service.createOrderIntent(ONE,'pending','cancelled','  Khách đổi ý  ');
  assert.equal(intent.reason,'Khách đổi ý'); assert.equal(intent.requestId,U(99999));
  assert.equal(service.orderFailureKind(new Error('ORDER_CONFLICT')),'reload');
  assert.equal(service.orderFailureKind(new Error('FORBIDDEN')),'permission');
  assert.equal(service.orderFailureKind(new Error('Failed to fetch')),'retry');
  assert.match(service.orderDate('2026-12-06T00:00:00Z'),/07:00/);
});
test('API retains idempotency values on retry and refuses an unconfigured order workflow',async()=>{
  const calls=[], order={id:ONE,history:[],allowed_transitions:['confirmed']};
  let data={order,repeated:false};
  const api=load('api/adminWorkspaceApi.ts',{
    './client':{db:()=>({rpc:async(name,args)=>{calls.push({name,args});return{data,error:null}}})},
    './errors':{unwrap:r=>r.data},'../services/admin-access':{validateAdminContext:v=>v},
  });
  const intent={orderId:ONE,expectedStatus:'pending',targetStatus:'confirmed',requestId:U(99999),reason:null};
  await api.transitionAdminOrder(intent); await api.transitionAdminOrder(intent);
  assert.deepEqual(calls[0],calls[1]); assert.equal(calls[0].args.p_request_id,intent.requestId);
  data={id:ONE}; await assert.rejects(api.getAdminOrder(ONE),/ORDER_WORKFLOW_NOT_CONFIGURED/);
  await api.getAdminOrders({branchId:b1,status:'confirmed',fulfillment:'pickup',search:'Khách',offset:25});
  assert.equal(calls.at(-1).args.p_fulfillment_type,'pickup'); assert.equal(calls.at(-1).args.p_branch_id,b1);
});
