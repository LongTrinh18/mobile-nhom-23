// Per-colour product photos (services/product-images.ts), the cart line photo and the share text.
// Run: npm run test:images
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const root = path.join(__dirname, '..');

function loader(mocks = {}) {
  const cache = new Map();
  function load(file) {
    if (cache.has(file)) return cache.get(file).exports;
    const mod = new Module(file, module);
    cache.set(file, mod); mod.filename = file; mod.paths = module.paths;
    mod.require = name => {
      if (Object.hasOwn(mocks, name)) return mocks[name];
      if (name.startsWith('.')) {
        const stem = path.resolve(path.dirname(file), name);
        const target = ['.ts', '.tsx', '.js'].map(ext => stem + ext).find(f => fs.existsSync(f));
        return load(target ?? stem);
      }
      return require(name);
    };
    const out = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }, fileName: file });
    mod._compile(out.outputText, file);
    return mod.exports;
  }
  return rel => load(path.join(root, rel));
}
const load = loader({
  'expo-linking': { createURL: (p, o) => 'uniqlomobile://' + p.replace(/^\//, '') + (o?.queryParams ? '?' + new URLSearchParams(o.queryParams) : '') },
  'expo-clipboard': {}, 'expo-sharing': {}, 'react-native': { Platform: { OS: 'ios' }, Share: {} },
});
const images = load('src/services/product-images.ts');
const adapter = load('src/services/cart-adapter.ts');
const share = load('src/services/product-share.ts');

const url = (color, n) => `https://cdn/products/AT001/${color}/${n}.webp`;
const tee = {
  id: 'p1', name: 'Áo thun', priceVnd: 149000, imageUrl: url('black', 1),
  images: [{ colorCode: 'black', url: url('black', 1) }, { colorCode: 'black', url: url('black', 2) },
    { colorCode: 'white', url: url('white', 1) }, { colorCode: 'white', url: url('white', 2) }],
  variants: [
    { id: 'v1', productId: 'p1', sku: 'AT001-BLACK-M', size: 'M', color: 'Đen', colorCode: 'black' },
    { id: 'v2', productId: 'p1', sku: 'AT001-WHITE-M', size: 'M', color: 'Trắng', colorCode: 'white' },
    { id: 'v3', productId: 'p1', sku: 'AT001-GREY-M', size: 'M', color: 'Xám', colorCode: 'grey' },
  ],
};

test('each colour shows its own photos, in order', () => {
  assert.deepEqual(images.imagesForColor(tee, 'Trắng'), [url('white', 1), url('white', 2)]);
  assert.equal(images.imageForColor(tee, 'Đen'), url('black', 1));
  assert.equal(images.imageForColorCode(tee, 'white'), url('white', 1));
  assert.deepEqual(images.colorCodesFor(tee, 'Đen'), ['black']);
  assert.deepEqual(images.productColors(tee), ['Đen', 'Trắng', 'Xám']);
});

test('a colour without photos falls back to shared photos, then to the cover', () => {
  assert.deepEqual(images.imagesForColor(tee, 'Xám'), [url('black', 1)], 'no shared photo → cover');
  const withShared = { ...tee, images: [...tee.images, { colorCode: null, url: 'https://cdn/common.webp' }] };
  assert.deepEqual(images.imagesForColor(withShared, 'Xám'), ['https://cdn/common.webp']);
  assert.deepEqual(images.imagesForColor({ variants: [], images: [] }, 'Đen'), []);
  assert.equal(images.imageForColor({ variants: [], images: [], imageUrl: 'cover' }, null), 'cover');
});

test('a cart line shows the photo of the colour that was added', () => {
  const catalog = { source: 'supabase', branches: [{ id: 'b1', name: 'CN01' }], products: [tee], stock: [] };
  const row = (id, variantId, color_code) => ({ id, user_id: 'u', variant_id: variantId, quantity: 1, added_at: '',
    variant: { id: variantId, sku: 'x', size: 'M', color_name: 'c', color_code, product: { id: 'p1', name: 'Áo thun', base_price: 149000, sale_price: null } } });
  const { items } = adapter.hydrateCart([row('c1', 'v2', 'white'), row('c2', 'v1', 'black')], catalog, 'b1');
  assert.deepEqual(items.map(item => item.imageUrl), [url('white', 1), url('black', 1)]);
});

test('the shared link opens the same colour and the text names it', () => {
  const product = { id: 'p1', name: 'Áo thun', priceVnd: 149000, variantId: 'v2', detail: 'Trắng · M' };
  assert.equal(share.productShareUrl(product), 'uniqlomobile://products/p1?variantId=v2');
  assert.equal(share.productShareUrl({ id: 'p1' }), 'uniqlomobile://products/p1');
  assert.equal(share.productShareText(product), 'Áo thun (Trắng · M)\n₫149.000');
});

test('Android sends the photo file and puts name, price and link on the clipboard', async () => {
  const calls = [];
  const androidShare = loader({
    'expo-linking': { createURL: p => 'uniqlomobile://' + p.replace(/^\//, '') },
    'expo-clipboard': { setStringAsync: async text => { calls.push(['clipboard', text]); } },
    'expo-sharing': { isAvailableAsync: async () => true, shareAsync: async (uri, options) => { calls.push(['file', uri, options.mimeType]); } },
    './share-image': { downloadShareImage: async () => ({ uri: 'file:///cache/share/san-pham-p1.webp', mimeType: 'image/webp' }), imageType: () => ({}) },
    'react-native': { Platform: { OS: 'android' }, Share: { share: async () => { throw new Error('text-only share must not run'); } } },
  })('src/services/product-share.ts');
  const outcome = await androidShare.shareProduct({ id: 'p1', name: 'Áo thun', priceVnd: 149000, imageUrl: url('white', 1), detail: 'Trắng · M' });
  assert.equal(outcome, 'shared-image');
  assert.deepEqual(calls[0], ['clipboard', 'Áo thun (Trắng · M)\n₫149.000\nuniqlomobile://products/p1']);
  assert.deepEqual(calls[1], ['file', 'file:///cache/share/san-pham-p1.webp', 'image/webp']);
});

test('iOS shares the photo and the text together; a failed download falls back to text', async () => {
  let payload;
  const make = image => loader({
    'expo-linking': { createURL: p => 'uniqlomobile://' + p.replace(/^\//, '') }, 'expo-clipboard': {}, 'expo-sharing': {},
    './share-image': { downloadShareImage: async () => image, imageType: () => ({}) },
    'react-native': { Platform: { OS: 'ios' }, Share: { dismissedAction: 'dismissed', share: async value => { payload = value; return { action: 'shared' }; } } },
  })('src/services/product-share.ts');
  const product = { id: 'p1', name: 'Áo thun', priceVnd: 149000, imageUrl: url('black', 1) };
  assert.equal(await make({ uri: 'file:///x.webp', mimeType: 'image/webp' }).shareProduct(product), 'shared');
  assert.equal(payload.url, 'file:///x.webp');
  assert.match(payload.message, /Áo thun\n₫149\.000\nuniqlomobile:\/\/products\/p1/);
  await make(null).shareProduct(product);
  assert.equal(payload.url, undefined, 'no photo attached when it could not be downloaded');
});
