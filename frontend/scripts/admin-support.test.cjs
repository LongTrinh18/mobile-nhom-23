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






const G=U(8100),C1=U(8101),C2=U(8102),UNASSIGNED=U(8103);
const GENERAL=U(8500),BR1=U(8501),BR2=U(8502),OWN_OTHER=U(8503),P1=U(8301),P2=U(8302);
let sequence=40000;
const key=()=>U(++sequence);
before(async()=>{
  await setupBase();
  for(const [id,name] of [[G,'Khách hỏi chung'],[C1,'Khách Quận 1'],[C2,'Khách Quận 7'],[UNASSIGNED,'Chưa phân công']])
    await db.query('insert into auth.users(id,email,raw_user_meta_data) values($1,$2,$3)',[id,id+'@test.local',JSON.stringify({full_name:name})]);
  await assert.rejects(db.query("update public.profiles set role='manager',branch_id=null where id=$1",[UNASSIGNED]),/profiles_manager_has_branch/);
  for(const [id,branch,owner] of [[P1,b1,C1],[P2,b2,C2]])
    await db.query("insert into public.orders(id,order_code,branch_id,user_id,subtotal_amount,total_amount,customer_name,customer_phone) values($1,$2,$3,$4,100000,100000,'Khách hỗ trợ','0900000000')",[id,'SUPPORT-'+id.slice(-4),branch,owner]);
  for(const [id,user,branch,order,handler,unread] of [[GENERAL,G,null,null,'ai',0],[BR1,C1,b1,P1,'staff',2],[BR2,C2,b2,P2,'staff',3],[OWN_OTHER,M1,b2,STAFF_OWN_OTHER,'staff',1]]){
    await db.query("insert into public.support_conversations(id,customer_id,customer_name,branch_id,order_id,handled_by,staff_unread,last_message_preview,last_sender_role) values($1,$2,$3,$4,$5,$6,$7,'Nội dung hỗ trợ','customer')",[id,user,'Khách-'+id.slice(-4),branch,order,handler,unread]);
    await db.query("insert into public.support_messages(conversation_id,sender_id,sender_role,sender_name,body) values($1,$2,'customer','Khách','Tin chào đầu tiên')",[id,user]);
  }
});
const inbox=(user=M1,branch=null,scope='all',status='open',handler=null,search=null,offset=0)=>rpc(user,'get_admin_support_inbox','$1,$2,$3,$4,$5,25,$6',[branch,scope,status,handler,search,offset]);
const thread=(user,id,before=null,limit=50)=>rpc(user,'get_admin_support_thread','$1,$2,$3,$4',[id,before?.created_at??null,before?.id??null,limit]);
const send=(user,id,body,request=key())=>rpc(user,'send_admin_support_message','$1,$2,$3',[id,body,request]);
test('admin sees all, assigned managers see their branch plus shared general, and counts follow the same scope',async()=>{
  assert.deepEqual(new Set((await inbox(ADMIN)).items.map(c=>c.id)),new Set([GENERAL,BR1,BR2,OWN_OTHER]));
  const a=await inbox(M1);assert.deepEqual(new Set(a.items.map(c=>c.id)),new Set([GENERAL,BR1]));assert.equal(a.unread_messages,2);
  assert.deepEqual(new Set((await inbox(M2)).items.map(c=>c.id)),new Set([GENERAL,BR2,OWN_OTHER]));
  assert.deepEqual(new Set((await inbox(ADMIN,b1)).items.map(c=>c.id)),new Set([GENERAL,BR1]));
  assert.equal((await inbox(M1,null,'general')).items[0].id,GENERAL);
  assert.equal((await inbox(M1,null,'branch')).items[0].id,BR1);
  assert.equal((await inbox(M1,null,'all','open','ai')).items[0].id,GENERAL);
  assert.equal((await inbox(M1,null,'all','open','unread')).items[0].id,BR1);
  assert.equal((await inbox(M1,null,'branch')).items[0].order_code,'SUPPORT-8301');
});
test('RLS and legacy mutation RPCs cannot use ownership or assigned_staff_id to bypass branch scope',async()=>{
  await db.query('update public.support_conversations set assigned_staff_id=$1 where id=$2',[M1,BR2]);
  for(const id of [BR2,OWN_OTHER]){
    await assert.rejects(thread(M1,id),/CONVERSATION_NOT_FOUND/);
    assert.equal((await as(M1,'select * from public.support_conversations where id=$1',[id])).length,0);
    assert.equal((await as(M1,'select * from public.support_messages where conversation_id=$1',[id])).length,0);
    for(const name of ['mark_support_read','close_support_conversation','resume_ai_assistant'])
      await assert.rejects(rpc(M1,name,'$1',[id]),/CONVERSATION_NOT_FOUND/);
    await assert.rejects(rpc(M1,'send_support_message',"$1,'Trái quyền'",[id]),/CONVERSATION_NOT_FOUND/);
    await assert.rejects(send(M1,id,'Trái quyền'),/CONVERSATION_NOT_FOUND/);
  }
  await assert.rejects(rpc(M1,'handoff_to_staff','$1',[OWN_OTHER]),/CONVERSATION_NOT_FOUND/);
});
test('unassigned/inactive/missing/customer/anonymous identities cannot use staff endpoints or shared inbox',async()=>{
  for(const uid of [UNASSIGNED,MISSING,CUSTOMER,null]){
    await assert.rejects(inbox(uid),/FORBIDDEN|NOT_AUTHENTICATED|permission denied/);
    await assert.rejects(thread(uid,GENERAL),/FORBIDDEN|NOT_AUTHENTICATED|permission denied/);
    await assert.rejects(send(uid,GENERAL,'Xin chào'),/FORBIDDEN|NOT_AUTHENTICATED|permission denied/);
  }
  assert.equal((await as(UNASSIGNED,'select * from public.support_conversations')).length,0);
  await db.query('update public.branches set is_active=false where id=$1',[b1]);
  await assert.rejects(inbox(M1),/FORBIDDEN/);await assert.rejects(send(M1,GENERAL,'Không phân công hợp lệ'),/FORBIDDEN/);
  assert.equal((await as(M1,'select * from public.support_messages where conversation_id=$1',[GENERAL])).length,0);
  assert.equal((await thread(ADMIN,BR1)).conversation.id,BR1);
  await db.query('update public.branches set is_active=true where id=$1',[b1]);
});
test('customers keep existing open/send/read/handoff behavior and only read their own conversations',async()=>{
  assert.equal((await rpc(G,'open_support_conversation')).id,GENERAL);
  assert.equal((await rpc(C1,'open_support_conversation','$1',[P1])).id,BR1);
  await rpc(G,'send_support_message',"$1,'Khách hỏi mới'",[GENERAL]);
  assert.equal((await rows('select staff_unread from public.support_conversations where id=$1',[GENERAL]))[0].staff_unread,0);
  await rpc(G,'handoff_to_staff','$1',[GENERAL]);
  assert.equal((await rows('select handled_by from public.support_conversations where id=$1',[GENERAL]))[0].handled_by,'staff');
  assert.ok((await as(G,'select * from public.support_messages where conversation_id=$1',[GENERAL])).length>0);
  assert.equal((await as(G,'select * from public.support_messages where conversation_id=$1',[BR1])).length,0);
  await assert.rejects(rpc(G,'send_support_message',"$1,'Sai khách'",[BR1]),/CONVERSATION_NOT_FOUND/);
  await assert.rejects(rpc(M1,'open_support_conversation'),/FORBIDDEN/);
});
test('web replies reuse existing messages, staff takeover, counters and customer notifications exactly once on retry',async()=>{
  const request=key(),before=(await rows("select count(*)::int n from public.notifications where support_conversation_id=$1",[GENERAL]))[0].n;
  const result=await send(M1,GENERAL,'  Nhân viên trả lời  ',request);
  assert.equal(result.sender_role,'staff');assert.equal(result.body,'Nhân viên trả lời');assert.equal(result.client_request_id,request);
  const repeat=await send(M1,GENERAL,'Nhân viên trả lời',request);assert.equal(repeat.id,result.id);
  const c=(await rows('select * from public.support_conversations where id=$1',[GENERAL]))[0];
  assert.equal(c.handled_by,'staff');assert.equal(c.assigned_staff_id,M1);assert.equal(c.staff_unread,0);
  assert.equal((await rows("select count(*)::int n from public.notifications where support_conversation_id=$1",[GENERAL]))[0].n,before+1);
  await assert.rejects(send(M1,GENERAL,'Nội dung khác',request),/SUPPORT_REQUEST_CONFLICT/);
  await assert.rejects(send(M1,BR1,'Nhân viên trả lời',request),/SUPPORT_REQUEST_CONFLICT/);
  assert.equal((await rows('select count(*)::int n from public.support_messages where sender_id=$1 and client_request_id=$2',[M1,request]))[0].n,1);
});
test('read, return-to-AI and close use existing shared state and closed threads reject new sends',async()=>{
  await rpc(M1,'mark_support_read','$1',[BR1]);
  assert.equal((await rows('select staff_unread from public.support_conversations where id=$1',[BR1]))[0].staff_unread,0);
  await rpc(M1,'resume_ai_assistant','$1',[BR1]);
  assert.equal((await thread(M1,BR1)).conversation.handled_by,'ai');
  await send(M1,BR1,'Tiếp quản lại');
  assert.equal((await thread(M1,BR1)).conversation.handled_by,'staff');
  const before=(await rows('select count(*)::int n from public.support_messages where conversation_id=$1',[BR1]))[0].n;
  await rpc(M1,'close_support_conversation','$1',[BR1]);
  assert.equal((await thread(M1,BR1)).conversation.status,'closed');
  await assert.rejects(send(M1,BR1,'Đã đóng'),/CONVERSATION_CLOSED/);
  assert.equal((await rows('select count(*)::int n from public.support_messages where conversation_id=$1',[BR1]))[0].n,before);
});
test('message history uses a stable timestamp/id cursor without duplicates or missing same-time messages',async()=>{
  for(let i=0;i<125;i++)await db.query("insert into public.support_messages(id,conversation_id,sender_id,sender_role,sender_name,body,created_at) values($1,$2,$3,'customer','Khách',$4,'2026-12-07T01:00:00Z')",[key(),GENERAL,G,'PAGE-MSG-'+i]);
  const first=await thread(M1,GENERAL),second=await thread(M1,GENERAL,first.messages[0]),third=await thread(M1,GENERAL,second.messages[0]);
  const all=[...first.messages,...second.messages,...third.messages];
  assert.equal(new Set(all.map(m=>m.id)).size,all.length);assert.equal(all.filter(m=>m.body.startsWith('PAGE-MSG-')).length,125);
  assert.equal(first.has_more,true);assert.equal(second.has_more,true);assert.equal(third.has_more,false);
  assert.deepEqual(first.messages.map(m=>m.id),[...first.messages].sort((a,b)=>a.created_at.localeCompare(b.created_at)||a.id.localeCompare(b.id)).map(m=>m.id));
  await assert.rejects(rpc(M1,'get_admin_support_thread',"$1,'2026-12-07'::timestamptz,null",[GENERAL]),/INVALID_REQUEST/);
});
test('closed inbox paging/search/filtering run only over authorized rows, including literal search characters',async()=>{
  for(let i=0;i<27;i++)await db.query("insert into public.support_conversations(customer_id,customer_name,branch_id,status,handled_by,staff_unread) values($1,'PAGE-CHAT %_',$2,'closed','staff',1)",[G,b1]);
  await db.query("insert into public.support_conversations(customer_id,customer_name,branch_id,status,handled_by) values($1,'PAGE-CHAT %_',$2,'closed','staff')",[G,b2]);
  const first=await inbox(M1,null,'branch','closed',null,'PAGE-CHAT %_'),next=await inbox(M1,null,'branch','closed',null,'PAGE-CHAT %_',25);
  assert.equal(first.total,27);assert.equal(first.unread_messages,27);assert.equal(first.items.length,25);assert.equal(next.items.length,2);
  assert.equal(new Set([...first.items,...next.items].map(c=>c.id)).size,27);
  assert.equal((await inbox(ADMIN,null,'branch','closed',null,'PAGE-CHAT %_')).total,28);
  await assert.rejects(inbox(M1,b2),/FORBIDDEN/);
  await assert.rejects(inbox(M1,null,'bad'),/INVALID_REQUEST/);
  await assert.rejects(send(M1,GENERAL,'x'.repeat(2001)),/INVALID_REQUEST/);
  await assert.rejects(send(M1,GENERAL,'   '),/INVALID_REQUEST/);
});
test('current parent order branch controls access even if stored conversation branch is stale',async()=>{
  await db.query('update public.orders set branch_id=$1 where id=$2',[b2,P1]);
  assert.equal((await inbox(M1,null,'all','closed')).items.some(c=>c.id===BR1),false);
  await assert.rejects(thread(M1,BR1),/CONVERSATION_NOT_FOUND/);
  assert.equal((await as(M1,'select * from public.support_messages where conversation_id=$1',[BR1])).length,0);
  assert.equal((await thread(M2,BR1)).conversation.branch_id,b2);
  await assert.rejects(rpc(M1,'mark_support_read','$1',[BR1]),/CONVERSATION_NOT_FOUND/);
  await db.query('update public.orders set branch_id=$1 where id=$2',[b1,P1]);
});
test('a staff attachment cannot reveal an order of another branch through a shared general chat',async()=>{
  const id=key();
  await db.query("insert into public.orders(id,order_code,user_id,branch_id,subtotal_amount,total_amount,customer_name,customer_phone) values($1,'GENERAL-OTHER-BRANCH',$2,$3,100000,100000,'Khách','0900000000')",[id,G,b2]);
  await assert.rejects(rpc(M1,'send_support_message',"$1,'Gắn đơn',null,$2",[GENERAL,id]),/ORDER_NOT_FOUND/);
  await rpc(G,'send_support_message',"$1,'Khách hỏi đơn của mình',null,$2",[GENERAL,id]);
});
test('branch reassignment and revocation apply immediately; raw writes and truncation stay blocked',async()=>{
  await db.query('update public.profiles set branch_id=$1 where id=$2',[b2,M1]);
  await assert.rejects(thread(M1,BR1),/CONVERSATION_NOT_FOUND/);assert.equal((await thread(M1,BR2)).conversation.id,BR2);
  await db.query("update public.profiles set role='customer' where id=$1",[M1]);await assert.rejects(inbox(M1),/FORBIDDEN/);
  await db.query("update public.profiles set role='manager',branch_id=$1 where id=$2",[b1,M1]);
  for(const uid of [M1,ADMIN]){
    await assert.rejects(as(uid,'truncate public.support_messages cascade'),/permission denied/);
    await assert.rejects(as(uid,"update public.support_conversations set branch_id=null where id=$1",[BR2]),/permission denied/);
    await assert.rejects(as(uid,"insert into public.support_messages(conversation_id,sender_role,sender_name,body) values($1,'staff','fake','fake')",[GENERAL]),/permission denied/);
  }
});
test('migration reruns preserve existing conversations, messages, client IDs and customer notifications',async()=>{
  const before={convs:await rows('select * from public.support_conversations order by id'),msgs:await rows('select * from public.support_messages order by id'),notes:await rows('select * from public.notifications order by id')};
  await db.exec(migration('25_admin_support_inbox.sql'));await db.exec(migration('25_admin_support_inbox.sql'));
  assert.deepEqual({convs:await rows('select * from public.support_conversations order by id'),msgs:await rows('select * from public.support_messages order by id'),notes:await rows('select * from public.notifications order by id')},before);
});
function load(relative,mocks={}) {
  const exports={},output=ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src',relative),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  new Function('exports','require',output)(exports,name=>{assert.ok(name in mocks,'Unexpected import: '+name);return mocks[name];});return exports;
}
test('client reconciliation removes a local retry bubble when the server/Realtime already saved its request key',()=>{
  const support=load('services/support.ts'),service=load('services/admin-support.ts',{'./support':support});
  const local={id:'local-key-1',pending:'failed',created_at:'2026-12-07T00:00:00Z',body:'test'},saved={id:'server-1',client_request_id:'key-1',created_at:'2026-12-07T00:00:00Z',body:'test'};
  assert.deepEqual(service.reconcileSupportMessages([local],[saved,saved]),[saved]);
  assert.equal(service.isSupportAccessError(new Error('UNKNOWN: CONVERSATION_NOT_FOUND')),true);
  assert.equal(service.isSupportAccessError(new Error('network timeout')),false);
});
test('admin API forwards branch/general, filters, stable message cursor and unchanged retry UUID',async()=>{
  const calls=[],api=load('api/adminSupportApi.ts',{'./client':{db:()=>({rpc:async(name,args)=>{calls.push({name,args});return {data:{},error:null};}})},'./errors':{unwrap:r=>r.data}});
  await api.getAdminSupportInbox({branchId:b1,scope:'general',status:'open',handler:'all',search:'',offset:25});
  assert.equal(calls[0].args.p_branch_id,b1);assert.equal(calls[0].args.p_scope,'general');assert.equal(calls[0].args.p_handler,null);
  await api.getAdminSupportThread(BR1,{id:GENERAL,created_at:'2026-12-07T00:00:00Z'});
  assert.equal(calls[1].args.p_before_id,GENERAL);
  await api.sendAdminSupportMessage(BR1,'test','same-key');await api.sendAdminSupportMessage(BR1,'test','same-key');
  assert.deepEqual(calls[2],calls[3]);
});
test('inbox return paths are internal and only allow UUID conversation details',()=>{
  const access=load('services/admin-access.ts');
  for(const path of ['/admin/inbox','/admin/inbox/'+BR1])assert.equal(access.adminReturnPath(path),path);
  for(const path of ['//evil.test/admin/inbox','https://evil.test/admin/inbox','/admin/inbox/not-an-id','/admin/inbox/'+BR1+'?next=evil'])
    assert.equal(access.adminReturnPath(path),'/admin');
});

test('service-role AI handoff remains supported without a customer JWT',async()=>{
  await db.exec("create or replace function auth.role() returns text language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.role',true),''),current_user::text) $$");
  await db.query("update public.support_conversations set handled_by='ai' where id=$1",[GENERAL]);
  await db.query("select set_config('request.jwt.claim.role','service_role',false)");
  await db.exec('set role service_role');
  try{assert.equal((await rows('select to_jsonb(public.handoff_to_staff($1)) as c',[GENERAL]))[0].c.handled_by,'staff');}
  finally{await db.exec('reset role');await db.query("select set_config('request.jwt.claim.role','',false)");}
});

test('customer order routing across branches starts a new thread and never transfers private old messages',async()=>{
  const order=key();
  await db.query("insert into public.orders(id,order_code,user_id,branch_id,subtotal_amount,total_amount,customer_name,customer_phone) values($1,'CUSTOMER-NEW-BRANCH',$2,$3,100000,100000,'Khách','0900000000')",[order,C2,b1]);
  const next=await rpc(C2,'open_support_conversation','$1',[order]);
  assert.notEqual(next.id,BR2);assert.equal(next.branch_id,b1);
  assert.equal((await thread(M2,BR2)).conversation.status,'closed');
  assert.equal((await thread(M1,next.id)).messages.length,0);
  await assert.rejects(thread(M1,BR2),/CONVERSATION_NOT_FOUND/);
  await assert.rejects(thread(M2,next.id),/CONVERSATION_NOT_FOUND/);
  assert.ok((await as(C2,'select * from public.support_messages where conversation_id=$1',[BR2])).length>0);
});
