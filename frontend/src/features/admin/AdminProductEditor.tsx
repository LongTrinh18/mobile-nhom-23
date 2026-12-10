import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, type Href } from 'expo-router';
import { Image, Platform, StyleSheet, View } from 'react-native';
import { getAdminProduct, getAdminProductOptions, saveAdminProduct, uploadProductImage } from '../../api/adminProductsApi';
import { adminErrorMessage } from '../../api/adminWorkspaceApi';
import { imageUrl } from '../../api/media';
import { AdminButton, AdminHeading, AdminStatus, adminStyles } from '../../components/admin/AdminUI';
import { AdminSelect } from '../../components/admin/AdminSelect';
import { AdminImagePicker } from '../../components/admin/AdminImagePicker';
import { Input } from '../../components/shop/Input';
import { Text } from '../../components/ui/Text';
import { confirmAction } from '../../lib/feedback';
import { uuidv4 } from '../../lib/uuid';
import { catalogSizes, productDraft, productPayload } from '../../services/admin-products';
import type { AdminCategory, AdminProduct, AdminProductVariant, ProductDraft } from '../../types/admin-products';
import { useAdminQuery } from './useAdminQuery';
import { useAdmin } from './AdminContext';

export function AdminProductEditor({ productId }: { productId?: string }) {
  const loader = useCallback(async () => {
    const [categories, product] = await Promise.all([getAdminProductOptions(), productId ? getAdminProduct(productId) : Promise.resolve(undefined)]);
    return { categories, product };
  }, [productId]);
  const query = useAdminQuery(loader, 'product-editor:' + (productId ?? 'new'));
  if (!query.data) return <View style={adminStyles.page}><AdminHeading title={productId ? 'Chỉnh sửa sản phẩm' : 'Thêm sản phẩm'} description="Sản phẩm, biến thể và hình ảnh." />
    <AdminStatus loading={query.loading} error={query.error} retry={query.retry} /></View>;
  return <ProductForm key={productId ?? 'new'} product={query.data.product} categories={query.data.categories} onReload={query.retry} />;
}

function ProductForm({ product, categories, onReload }: { product?: AdminProduct; categories: AdminCategory[]; onReload: () => void }) {
  const router = useRouter();
  const { refresh } = useAdmin();
  const [initial] = useState(() => productDraft(product));
  const [draft, setDraft] = useState(initial);
  const [saved, setSaved] = useState<AdminProduct | undefined>(product);
  const [baseline, setBaseline] = useState(() => JSON.stringify(initial));
  // The create draft owns one UUID; it must not change while files are being uploaded.
  const [tab, setTab] = useState<'info' | 'variants' | 'images'>('info');
  const [saving, setSaving] = useState(false), [uploading, setUploading] = useState(false);
  const [failure, setFailure] = useState(''), [success, setSuccess] = useState('');
  const lock = useRef(false), mounted = useRef(true);
  const dirty = JSON.stringify(draft) !== baseline;
  const busy = saving || uploading;
  const category = categories.find(item => item.id === draft.category_id);
  const persistedVariants = new Set(saved?.variants.map(item => item.id));
  const colors = [...new Map(draft.variants.filter(item => item.color_code.trim()).map(item =>
    [item.color_code.trim().toLowerCase(), item.color_name.trim() || item.color_code.trim()] as const)).entries()];
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (Platform.OS !== 'web' || !dirty || typeof window === 'undefined') return;
    const prevent = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', prevent);
    return () => window.removeEventListener('beforeunload', prevent);
  }, [dirty]);
  function patch<K extends keyof ProductDraft>(key: K, value: ProductDraft[K]) {
    setDraft(previous => ({ ...previous, [key]: value })); setSuccess('');
  }
  function variantPatch(id: string, key: keyof AdminProductVariant, value: string | boolean) {
    setDraft(previous => ({ ...previous, variants: previous.variants.map(item => item.id === id ? { ...item, [key]: value } : item) })); setSuccess('');
  }
  async function leave(action: () => void) {
    if (busy) return;
    if (!dirty || await confirmAction('Có thay đổi chưa lưu', 'Bỏ bản nhập hiện tại và tiếp tục?', 'Tiếp tục')) action();
  }
  async function save() {
    if (lock.current) return;
    setFailure(''); setSuccess('');
    let payload: ReturnType<typeof productPayload>;
    try { payload = productPayload(draft, categories); } catch (error) { setFailure((error as Error).message); return; }
    lock.current = true;
    try {
      const stopping = (saved?.is_active && !draft.is_active) || saved?.variants.some(old =>
        old.is_active && draft.variants.some(next => next.id === old.id && !next.is_active));
      if (stopping && !await confirmAction('Ngừng kinh doanh', 'Sản phẩm/SKU đã chọn sẽ ngừng nhận đơn mới. Các đơn đã đặt và tồn kho được giữ nguyên.', 'Lưu thay đổi')) return;
      setSaving(true);
      const result = await saveAdminProduct(payload, saved?.version ?? null);
      if (!mounted.current) return;
      const next = productDraft(result);
      setDraft(next); setBaseline(JSON.stringify(next)); setSaved(result); setSuccess('Đã lưu sản phẩm.');
      if (!product) router.replace(('/admin/products/' + result.id + '/edit') as Href);
    } catch (error) {
      if (mounted.current) {
        setFailure(adminErrorMessage(error));
        if (/FORBIDDEN|NOT_AUTHENTICATED|permission denied/.test(String(error))) void refresh();
      }
    }
    finally { lock.current = false; if (mounted.current) setSaving(false); }
  }
  async function upload(files: File[]) {
    if (lock.current) return;
    if (draft.media.length + files.length > 30) { setFailure('Tối đa 30 ảnh cho một sản phẩm.'); return; }
    lock.current = true; setUploading(true); setFailure(''); setSuccess('');
    try {
      for (const file of files) {
        const media = await uploadProductImage(draft.id, file, draft.media.length + 1);
        if (!mounted.current) return;
        setDraft(previous => ({ ...previous, media: [...previous.media, media] }));
      }
    } catch (error) { if (mounted.current) setFailure(error instanceof Error ? error.message : 'Không tải được ảnh. Vui lòng thử lại.'); }
    finally { lock.current = false; if (mounted.current) setUploading(false); }
  }
  function addVariant() {
    patch('variants', [...draft.variants, { id: uuidv4(), sku: draft.code ? draft.code + '-NEW-' + (draft.variants.length + 1) : '',
      color_code: '', color_name: '', size: catalogSizes(category).includes('M') ? 'M' : catalogSizes(category)[0], is_active: true }]);
  }
  function moveImage(index: number, direction: number) {
    const media = [...draft.media]; [media[index], media[index + direction]] = [media[index + direction], media[index]]; patch('media', media);
  }
  return <View style={adminStyles.page}>
    <AdminHeading title={saved ? 'Sửa ' + saved.code : 'Thêm sản phẩm'} description="Danh mục dùng chung toàn hệ thống · Giá áp dụng cho tất cả SKU.">
      <AdminButton title="Danh sách sản phẩm" disabled={busy} onPress={() => { void leave(() => router.push('/admin/products' as Href)); }} />
      {saved && <AdminButton title="Tải bản mới" disabled={busy} onPress={() => { void leave(onReload); }} />}
      <AdminButton title={saving ? 'Đang lưu…' : saved ? 'Lưu thay đổi' : 'Tạo sản phẩm'} primary disabled={busy} onPress={() => { void save(); }} />
    </AdminHeading>
    {!!failure && <View accessibilityRole="alert" style={styles.error}><Text style={styles.errorText}>{failure}</Text></View>}
    {!!success && <Text accessibilityLiveRegion="polite" style={styles.success}>{success}</Text>}
    <View style={adminStyles.row}>
      <Text style={adminStyles.description}>{uploading ? 'Đang tải ảnh…' : dirty ? 'Có thay đổi chưa lưu' : saved ? 'Đã lưu' : 'Sản phẩm mới'}</Text>
      {saved?.has_transactions && <Text style={styles.history}>Đã có giao dịch · Giữ nguyên lịch sử đơn hàng</Text>}
    </View>
    <View style={adminStyles.row}>
      <AdminButton title="Thông tin sản phẩm" primary={tab === 'info'} onPress={() => setTab('info')} />
      <AdminButton title={'Biến thể (' + draft.variants.length + ')'} primary={tab === 'variants'} onPress={() => setTab('variants')} />
      <AdminButton title={'Hình ảnh (' + draft.media.length + ')'} primary={tab === 'images'} onPress={() => setTab('images')} />
    </View>
    {tab === 'info' && <View style={styles.sections}>
      <View style={[adminStyles.panel, styles.section]}>
        <Text style={adminStyles.panelTitle}>Thông tin cơ bản</Text>
        <Input label="Mã sản phẩm" value={draft.code} onChangeText={value => patch('code', value.toUpperCase())} editable={!busy} autoCapitalize="characters" maxLength={64} placeholder="VD: AT002" />
        <Input label="Tên sản phẩm" value={draft.name} onChangeText={value => patch('name', value)} editable={!busy} maxLength={200} placeholder="VD: Áo thun AIRism" />
        <AdminSelect label="Danh mục" value={draft.category_id} disabled={busy} onChange={value => patch('category_id', value)}
          options={categories.map(item => ({ value: item.id, label: item.name }))} />
        <AdminSelect label="Form" value={draft.fit} disabled={busy} onChange={value => patch('fit', value as ProductDraft['fit'])}
          options={[{ value: 'regular', label: 'Regular' }, { value: 'slim', label: 'Slim' }, { value: 'oversize', label: 'Oversize' }]} />
        <Input label="Chất liệu" value={draft.material} onChangeText={value => patch('material', value)} editable={!busy} maxLength={500} />
        <Input label="Mô tả" multiline value={draft.description} onChangeText={value => patch('description', value)} editable={!busy} maxLength={10000} />
      </View>
      <View style={[adminStyles.panel, styles.section]}>
        <Text style={adminStyles.panelTitle}>Giá và trạng thái</Text>
        <Input label="Giá gốc (VND)" value={draft.base_price} onChangeText={value => patch('base_price', value)} editable={!busy} keyboardType="numeric" placeholder="VD: 199000" />
        <Input label="Giá khuyến mãi (VND)" value={draft.sale_price} onChangeText={value => patch('sale_price', value)} editable={!busy} keyboardType="numeric" hint="Để trống nếu không giảm giá." />
        <AdminSelect label="Trạng thái sản phẩm" value={draft.is_active ? 'active' : 'inactive'} disabled={busy}
          onChange={value => patch('is_active', value === 'active')} options={[{ value: 'active', label: 'Đang kinh doanh' }, { value: 'inactive', label: 'Ngừng kinh doanh' }]} />
        <Text style={adminStyles.description}>Ngừng kinh doanh không hủy đơn, không thay giá của đơn cũ và không thay đổi tồn kho.</Text>
        {category && <Text style={adminStyles.description}>Size theo danh mục: {category.size_type === 'letter' ? 'XXS–XXL' : category.size_type === 'waist' ? 'Vòng eo 28–36' : 'Chiều cao 60–160 cm'}.</Text>}
      </View>
    </View>}
    {tab === 'variants' && <View style={{ gap: 18 }}>
      <View style={adminStyles.row}><Text style={adminStyles.description}>Mỗi SKU là một cặp màu/size. SKU mới có tồn kho ban đầu bằng 0.</Text>
        <AdminButton title="Thêm SKU" disabled={busy || draft.variants.length >= 200} primary onPress={addVariant} /></View>
      {!draft.variants.length && <View style={adminStyles.panel}><AdminStatus empty="Chưa có biến thể. Thêm SKU theo màu và size để nhập kho, bán hàng." /></View>}
      {draft.variants.map((variant, index) => <View key={variant.id} style={[adminStyles.panel, styles.section]}>
        <View style={adminStyles.row}><Text style={adminStyles.panelTitle}>{'SKU ' + (index + 1)}</Text>
          {!!variant.has_transactions && <Text style={styles.history}>Đã có giao dịch</Text>}
          {!persistedVariants.has(variant.id) && <AdminButton title={'Bỏ SKU mới ' + (index + 1)} disabled={busy}
            onPress={() => patch('variants', draft.variants.filter(item => item.id !== variant.id))} />}</View>
        <View style={styles.fields}>
          <View style={styles.field}><Input label={'Mã SKU ' + (index + 1)} value={variant.sku} onChangeText={value => variantPatch(variant.id, 'sku', value.toUpperCase())} editable={!busy} autoCapitalize="characters" maxLength={100} /></View>
          <View style={styles.field}><Input label={'Mã màu ' + (index + 1)} value={variant.color_code} onChangeText={value => variantPatch(variant.id, 'color_code', value.toLowerCase())} editable={!busy} autoCapitalize="none" placeholder="VD: black" maxLength={64} /></View>
          <View style={styles.field}><Input label={'Tên màu ' + (index + 1)} value={variant.color_name} onChangeText={value => variantPatch(variant.id, 'color_name', value)} editable={!busy} placeholder="VD: Đen" maxLength={80} /></View>
          <View style={styles.field}><Input label={'Size ' + (index + 1)} value={variant.size} onChangeText={value => variantPatch(variant.id, 'size', value.toUpperCase())} editable={!busy} autoCapitalize="characters" maxLength={4} hint={category?.size_type === 'waist' ? '28–36' : category?.size_type === 'height' ? '60–160' : 'XXS, XS, S, M, L, XL, XXL'} /></View>
          <View style={styles.field}><AdminSelect label={'Trạng thái SKU ' + (index + 1)} value={variant.is_active ? 'active' : 'inactive'} disabled={busy}
            onChange={value => variantPatch(variant.id, 'is_active', value === 'active')} options={[{ value: 'active', label: 'Đang kinh doanh' }, { value: 'inactive', label: 'Ngừng kinh doanh' }]} /></View>
        </View>
      </View>)}
    </View>}
    {tab === 'images' && <View style={{ gap: 18 }}>
      <View style={[adminStyles.panel, styles.section]}><AdminImagePicker disabled={busy || draft.media.length >= 30} onPick={files => { void upload(files); }} />
        <Text style={adminStyles.description}>Chọn ảnh dùng chung hoặc gắn với màu. Ảnh đứng trước được ưu tiên làm ảnh đại diện.</Text>
        <Text style={adminStyles.description}>Gỡ ảnh khỏi danh mục vẫn giữ ảnh đã lưu trong lịch sử đơn hàng.</Text></View>
      {draft.media.map((media, index) => <View key={media.id} style={[adminStyles.panel, styles.section]}>
        <View style={styles.fields}>
          <Image accessibilityLabel={'Ảnh sản phẩm ' + (index + 1)} source={{ uri: imageUrl(media.path) ?? undefined }}
            style={{ width: 140, maxWidth: '100%', height: 170, borderRadius: 10, backgroundColor: '#F1F4FA', resizeMode: 'contain' }} />
          <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 200, minWidth: 0, gap: 14 }}>
            <Text style={adminStyles.panelTitle}>{'Ảnh ' + (index + 1)}</Text>
            <AdminSelect label={'Màu ảnh ' + (index + 1)} value={media.color_code ?? '__common__'} disabled={busy}
              options={[{ value: '__common__', label: 'Dùng chung mọi màu' }, ...colors.map(([value, label]) => ({ value, label }))]}
              onChange={value => patch('media', draft.media.map(item => item.id === media.id ? { ...item, color_code: value === '__common__' ? null : value } : item))} />
            <Input label={'Nguồn ảnh ' + (index + 1)} value={media.source_url ?? ''} editable={!busy} maxLength={2000} hint="URL nguồn hoặc ghi rõ ảnh tự chụp."
              onChangeText={value => patch('media', draft.media.map(item => item.id === media.id ? { ...item, source_url: value } : item))} />
            <Input label={'Quyền sử dụng ảnh ' + (index + 1)} value={media.license ?? ''} editable={!busy} maxLength={200} hint="Điền giấy phép hoặc quyền sở hữu ảnh."
              onChangeText={value => patch('media', draft.media.map(item => item.id === media.id ? { ...item, license: value } : item))} />
          </View>
        </View>
        <View style={adminStyles.row}>
          <AdminButton title={'Đưa ảnh ' + (index + 1) + ' lên trước'} disabled={busy || index === 0} onPress={() => moveImage(index, -1)} />
          <AdminButton title={'Đưa ảnh ' + (index + 1) + ' xuống sau'} disabled={busy || index === draft.media.length - 1} onPress={() => moveImage(index, 1)} />
          <AdminButton title={'Gỡ ảnh ' + (index + 1)} disabled={busy} onPress={() => { void (async () => {
            if (await confirmAction('Gỡ ảnh khỏi sản phẩm', 'Ảnh sẽ không còn xuất hiện trong danh mục. Lịch sử đơn hàng được giữ nguyên.', 'Gỡ ảnh'))
              patch('media', draft.media.filter(item => item.id !== media.id));
          })(); }} />
        </View>
      </View>)}
    </View>}
  </View>;
}
const styles = StyleSheet.create({
  sections: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: 22 },
  section: { flexGrow: 1, flexShrink: 1, flexBasis: 250, minWidth: 0, padding: 24, gap: 20 },
  fields: { flexDirection: 'row', flexWrap: 'wrap', gap: 18 },
  field: { flexGrow: 1, flexShrink: 1, flexBasis: 180, minWidth: 0 }, error: { backgroundColor: '#FFF0F2', borderRadius: 10, padding: 16 },
  errorText: { fontSize: 15, lineHeight: 24, color: '#A82B44' }, success: { fontSize: 15, color: '#176644' },
  history: { fontSize: 14, color: '#2858B7', backgroundColor: '#E9F0FF', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 7 },
});
