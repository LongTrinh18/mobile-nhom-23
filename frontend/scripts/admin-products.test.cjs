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
before(async () => {
  await db.exec("grant usage on schema storage to authenticated; grant select,insert,update,delete on storage.objects to authenticated; alter table storage.objects enable row level security;");
});
after(async () => db.close());


const PRODUCT=U(8001), V=U(8002), V2=U(8003), PIC1=U(8004), PIC2=U(8005);
let doc, categoryId;
const save = async (product, variants=product.variants ?? [], media=product.media ?? [], version=product.version ?? null, uid=ADMIN) =>
  rpc(uid,'admin_save_product','$1::jsonb,$2::jsonb,$3::jsonb,$4',[JSON.stringify(product),JSON.stringify(variants),JSON.stringify(media),version]);
const fresh = () => rpc(ADMIN,'get_admin_product','$1',[PRODUCT]);
const pathFor = id => 'products/'+PRODUCT+'/'+id+'.png';
const photo = id => ({ id, path:pathFor(id), bucket:'product-images', color_code:null,sort_order:1,source_url:'Ảnh tự chụp',license:'Cửa hàng sở hữu' });

test('only Admin can read management data or call catalog writes; raw writes cannot bypass validation', async () => {
  categoryId=(await rows("select category_id from public.products where code='AT001'"))[0].category_id;
  for(const uid of [null,M1,M2,CUSTOMER,MISSING]) {
    for(const name of ['get_admin_product_options','get_admin_products']) await assert.rejects(rpc(uid,name), e=>e.code==='42501');
    await assert.rejects(rpc(uid,'get_admin_product','$1',[PRODUCT]), e=>e.code==='42501');
    await assert.rejects(save({id:PRODUCT},[],[],null,uid), e=>e.code==='42501');
  }
  assert.ok((await rpc(ADMIN,'get_admin_product_options')).some(c=>c.id===categoryId && c.size_type==='letter'));
  for(const uid of [ADMIN,M1,CUSTOMER]) {
    await assert.rejects(as(uid,"update public.products set name='Bypass' where code='AT001'"),/permission denied/);
    await assert.rejects(as(uid,"delete from public.product_variants"),/permission denied/);
    await assert.rejects(as(uid,"delete from public.product_media"),/permission denied/);
    await assert.rejects(as(uid,"truncate public.product_media"),/permission denied/);
  }
});

test('Admin creates product, prices, SKU and image metadata atomically; new SKU inventory remains zero',async()=>{
  await as(ADMIN,"insert into storage.objects(bucket_id,name) values('product-images',$1)",[pathFor(PIC1)]);
  const product={id:PRODUCT,code:'TEST-CATALOG',name:'Sản phẩm kiểm thử',category_id:categoryId,fit:'regular',description:'Mô tả',material:'Cotton',base_price:199000,sale_price:149000,is_active:true};
  const variant={id:V,sku:'TEST-CATALOG-BLACK-M',color_code:'black',color_name:'Đen',size:'M',is_active:true};
  doc=await save(product,[variant],[photo(PIC1)]);
  assert.equal(doc.version,1); assert.equal(doc.media.length,1); assert.equal(doc.variants.length,1); assert.equal(doc.has_transactions,false);
  assert.equal((await rows('select count(*)::int n from public.inventory where variant_id=$1',[V]))[0].n,0);
  const stock=await rpc(M1,'get_admin_inventory','null,100,0,$1',['TEST-CATALOG']);
  assert.equal(stock.items.length,1); assert.equal(stock.items[0].available_quantity,0);
  assert.equal((await rpc(ADMIN,'get_admin_products',"$1,true,1,0",['TEST-CATALOG-BLACK-M'])).items[0].id,PRODUCT);
});

test('invalid prices, sizes, duplicate codes/SKUs and foreign product IDs roll back all edits',async()=>{
  const original=await fresh();
  const invalids=[
    [{...original,base_price:0},original.variants,/INVALID_PRICE/],
    [{...original,sale_price:999999},original.variants,/INVALID_PRICE/],
    [{...original,base_price:1.5},original.variants,/INVALID_PRICE|INVALID_REQUEST/],
    [{...original,name:'Wrong'},[{...original.variants[0],size:'BAD'}],/INVALID_VARIANT/],
    [{...original,name:'Wrong'},[...original.variants,{...original.variants[0],id:V2}],/DUPLICATE_CATALOG/],
    [{...original,code:'AT001'},original.variants,/DUPLICATE_CATALOG/],
    [{...original,name:'Wrong'},[{...original.variants[0],sku:'AT001-BLACK-M'}],/DUPLICATE_CATALOG/],
  ];
  const foreign=(await rows("select id from public.product_variants where sku='SM001-BLUE-L'"))[0].id;
  invalids.push([{...original,name:'Wrong'},[{...original.variants[0],id:foreign}],/INVALID_VARIANT/]);
  for(const [p,v,pattern] of invalids) {
    await assert.rejects(save(p,v),pattern);
    const current=await fresh(); assert.equal(current.version,original.version); assert.equal(current.name,original.name); assert.equal(current.base_price,original.base_price);
  }
});

test('version check rejects stale editors and omitting an existing SKU never deletes it',async()=>{
  const old=await fresh();
  doc=await save({...old,name:'Tên mới'},[{...old.variants[0],size:'L'}]);
  assert.equal(doc.version,old.version+1);
  await assert.rejects(save({...old,name:'Lost update'}),/VERSION_CONFLICT/);
  assert.equal((await fresh()).name,'Tên mới');
  const omitted=await save(doc,[]);
  assert.equal(omitted.variants.length,1); assert.equal(omitted.variants[0].id,V);
  doc=omitted;
});

test('ordered names, codes, SKU, colour, size and unit price survive catalog edits and discontinuation',async()=>{
  const old=await rpc(ADMIN,'get_admin_product','$1',[(await rows("select id from public.products where code='AT001'"))[0].id]);
  const line=(await rows('select * from public.order_items where order_id=$1',[ONE]))[0];
  const inventory=await rows('select variant_id,quantity,reserved_quantity from public.inventory where variant_id=$1',[line.variant_id]);
  const changed=await save({...old,name:'Tên sau giao dịch',code:'AT001-UPDATED',base_price:299000,sale_price:null,is_active:false},
    old.variants.map(v=>({...v,is_active:false,color_name:v.color_code==='black'?'Đen mới':v.color_name})));
  const after=(await rows('select * from public.order_items where id=$1',[line.id]))[0];
  for(const key of ['unit_price','product_code_snapshot','product_name_snapshot','sku_snapshot','color_name_snapshot','size_snapshot','image_path_snapshot']) assert.equal(after[key],line[key],key);
  assert.deepEqual(await rows('select variant_id,quantity,reserved_quantity from public.inventory where variant_id=$1',[line.variant_id]),inventory);
  const detail=await rpc(M1,'get_admin_order','$1',[ONE]);
  assert.equal(detail.items[0].product_name,line.product_name_snapshot); assert.equal(detail.items[0].sku,line.sku_snapshot);
  assert.equal((await as(null,'select id from public.products where id=$1',[old.id])).length,0);
  assert.equal((await as(null,'select id from public.product_variants where product_id=$1',[old.id])).length,0);
  assert.equal((await as(null,'select id from public.v_product_catalog where id=$1',[old.id])).length,0);
  await assert.rejects(rows('delete from public.products where id=$1',[old.id]),/CATALOG_DELETE_FORBIDDEN/);
  await assert.rejects(rows('delete from public.product_variants where id=$1',[line.variant_id]),/CATALOG_DELETE_FORBIDDEN/);
  await assert.rejects(rows("update public.order_items set product_name_snapshot='Tampered' where id=$1",[line.id]),/HISTORY_READ_ONLY/);
  await rpc(M1,'update_order_status',"$1,'confirmed'",[ONE]);
  assert.equal((await rows('select status from public.orders where id=$1',[ONE]))[0].status,'confirmed');
  await assert.rejects(rpc(CUSTOMER,'place_order',"p_items=>$1::jsonb,p_fulfillment_type=>'pickup',p_customer_name=>'Khách thử',p_customer_phone=>'0912345678',p_idempotency_key=>$2::uuid,p_branch_id=>$3::uuid",
    [JSON.stringify([{variant_id:line.variant_id,quantity:1}]),U(8900),b1]),/VARIANT_NOT_AVAILABLE|VARIANT_NOT_FOUND/);
  assert.equal(changed.is_active,false);
});

test('photo replacement archives metadata; old order photos and Storage files are retained',async()=>{
  let product=await fresh();
  await db.query('insert into public.order_items(order_id,variant_id,product_id,quantity,unit_price) values($1,$2,$3,1,149000)',[TWO,V,PRODUCT]);
  const snapshot=(await rows('select image_path_snapshot from public.order_items where variant_id=$1',[V]))[0].image_path_snapshot;
  assert.equal(snapshot,pathFor(PIC1));
  await as(ADMIN,"insert into storage.objects(bucket_id,name) values('product-images',$1)",[pathFor(PIC2)]);
  product=await save(product,product.variants,[photo(PIC2)]);
  assert.equal(product.media.length,1); assert.equal(product.media[0].id,PIC2);
  assert.equal((await rows('select is_active from public.product_media where id=$1',[PIC1]))[0].is_active,false);
  assert.equal((await as(null,'select id from public.product_media where id=$1',[PIC1])).length,0);
  assert.equal((await as(ADMIN,'select thumbnail_path from public.v_product_catalog where id=$1',[PRODUCT]))[0].thumbnail_path,pathFor(PIC2));
  assert.equal((await rows('select image_path_snapshot from public.order_items where variant_id=$1',[V]))[0].image_path_snapshot,snapshot);
  assert.equal((await as(ADMIN,'delete from storage.objects where name=$1 returning name',[pathFor(PIC1)])).length,0);
  assert.equal((await as(ADMIN,"update storage.objects set name='overwritten.png' where name=$1 returning name",[pathFor(PIC2)])).length,0);
  await assert.rejects(rows('delete from public.product_media where id=$1',[PIC1]),/CATALOG_DELETE_FORBIDDEN/);
  // A colour without own/shared images uses the same cover fallback as the shopping app.
  product=await save(product,[...product.variants,{id:V2,sku:'TEST-CATALOG-WHITE-M',color_code:'white',color_name:'Trắng',size:'M',is_active:true}],
    product.media.map(m=>({...m,color_code:'black'})));
  await db.query('insert into public.order_items(order_id,variant_id,product_id,quantity,unit_price) values($1,$2,$3,1,149000)',[TWO,V2,PRODUCT]);
  assert.equal((await rows('select image_path_snapshot from public.order_items where variant_id=$1',[V2]))[0].image_path_snapshot,pathFor(PIC2));
});

test('invalid/foreign images never attach; Storage accepts only Admin raster uploads and permits orphan cleanup',async()=>{
  const product=await fresh(), oldVersion=product.version;
  await assert.rejects(save(product,product.variants,[{...photo(U(8990)),path:'products/foreign/evil.svg'}]),/INVALID_MEDIA/);
  await assert.rejects(save(product,product.variants,[{...photo(PIC2),source_url:null,license:null}]),/INVALID_MEDIA/);
  await assert.rejects(save(product,product.variants,[{...product.media[0],color_code:'red-not-existing'}]),/INVALID_MEDIA/);
  assert.equal((await fresh()).version,oldVersion);
  await assert.rejects(as(ADMIN,"insert into storage.objects(bucket_id,name) values('product-images','products/unsafe.svg')"),/row-level security/);
  const orphan=pathFor(U(8991));
  await assert.rejects(as(M1,"insert into storage.objects(bucket_id,name) values('product-images',$1)",[orphan]),/row-level security/);
  await as(ADMIN,"insert into storage.objects(bucket_id,name) values('product-images',$1)",[orphan]);
  assert.equal((await as(ADMIN,'delete from storage.objects where name=$1 returning name',[orphan])).length,1);
});

test('migration is rerunnable without rewriting snapshots or versions; deactivation stays recoverable',async()=>{
  const before=await fresh(), history=await rows('select * from public.order_items order by id');
  await db.exec(migration('19_admin_products.sql'));
  assert.deepEqual(await rows('select * from public.order_items order by id'),history);
  assert.equal((await fresh()).version,before.version);
  const stopped=await save({...before,is_active:false},before.variants.map(v=>({...v,is_active:false})));
  assert.equal((await rpc(ADMIN,'get_admin_products',"$1,false",['TEST-CATALOG'])).items[0].id,PRODUCT);
  const restored=await save({...stopped,is_active:true},stopped.variants.map(v=>({...v,is_active:true})));
  assert.equal(restored.id,PRODUCT); assert.equal(restored.variants[0].id,V);
});

function load(relative,mocks={}) {
  const exports={}, output=ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src',relative),'utf8'),
    {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  new Function('require','exports',output)(name=>{assert.ok(Object.hasOwn(mocks,name),'Unexpected import '+name);return mocks[name]},exports);
  return exports;
}
test('client validation preserves all SKU IDs, enforces category sizes/prices/duplicates and normalizes media order',()=>{
  const api=load('services/admin-products.ts',{'../lib/uuid':{uuidv4:()=>PRODUCT}});
  const category=[{id:categoryId,size_type:'letter'}];
  const draft=api.productDraft({...doc,variants:doc.variants,media:[]});
  assert.equal(api.productPayload(draft,category).variants[0].id,V);
  assert.throws(()=>api.productPayload({...draft,sale_price:'999999'},category),/không vượt/);
  assert.throws(()=>api.productPayload({...draft,variants:[...draft.variants,{...draft.variants[0],id:V2}]},category),/Không trùng/);
  assert.throws(()=>api.productPayload({...draft,variants:[{...draft.variants[0],size:'200'}]},category),/Size/);
  assert.deepEqual(api.catalogSizes({size_type:'waist'}),['28','29','30','31','32','33','34','35','36']);
  assert.equal(api.catalogSizes({size_type:'height'}).at(-1),'160');
});

test('image upload validates real raster signatures and uses new immutable paths without upsert or automatic deletion',async()=>{
  const validation=load('services/admin-products.ts',{'../lib/uuid':{uuidv4:()=>PIC2}});
  const file={size:12,type:'image/png',arrayBuffer:async()=>Uint8Array.from([137,80,78,71,13,10,26,10,0,0,0,0]).buffer};
  assert.equal(await validation.validateCatalogImage(file),'png');
  await assert.rejects(validation.validateCatalogImage({...file,type:'image/svg+xml'}),/JPEG, PNG/);
  await assert.rejects(validation.validateCatalogImage({...file,size:6*1024*1024}),/5 MB/);
  await assert.rejects(validation.validateCatalogImage({...file,arrayBuffer:async()=>new ArrayBuffer(12)}),/JPEG, PNG/);
  const calls=[];
  const api=load('api/adminProductsApi.ts',{
    './client':{db:()=>({storage:{from:bucket=>({upload:async(...args)=>{calls.push({bucket,args});return{error:null}}})},
      rpc:async()=>({error:new Error('VERSION_CONFLICT')})})},
    './errors':{unwrap:result=>{if(result.error)throw result.error;return result.data}},
    '../lib/uuid':{uuidv4:()=>PIC2},'../services/admin-products':validation,
  });
  const photo=await api.uploadProductImage(PRODUCT,file,1);
  assert.equal(photo.path,pathFor(PIC2)); assert.equal(calls[0].args[2].upsert,false);
  await assert.rejects(api.saveAdminProduct({product:{},variants:[],media:[]},1),/VERSION_CONFLICT/);
  assert.equal(calls.length,1,'failed save does not delete any uploaded or historical photo');
});

test('mobile order history uses snapshots when catalog joins are hidden or labels have changed',()=>{
  const {withOrderSnapshot}=load('services/order-history.ts');
  const line={product_name_snapshot:'Tên lúc mua',product_code_snapshot:'OLD',sku_snapshot:'OLD-BLACK-M',
    color_code_snapshot:'black',color_name_snapshot:'Đen cũ',size_snapshot:'M',unit_price:149000,variant:null};
  const restored=withOrderSnapshot(line);
  assert.equal(restored.variant.product.name,'Tên lúc mua'); assert.equal(restored.variant.sku,'OLD-BLACK-M');
  assert.equal(restored.variant.color_name,'Đen cũ'); assert.equal(restored.unit_price,149000);
  assert.equal(withOrderSnapshot({...line,variant:{product:{name:'Tên mới'}},product_name_snapshot:'Tên cũ'}).variant.product.name,'Tên cũ');
});
