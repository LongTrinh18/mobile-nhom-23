import { useCallback, useState } from 'react';
import { useRouter, type Href } from 'expo-router';
import { Image, Pressable, ScrollView, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { getAdminProducts } from '../../../../api/adminProductsApi';
import { imageUrl } from '../../../../api/media';
import { AdminCatalogGuard } from '../../../../components/admin/AdminCatalogGuard';
import { AdminButton, AdminHeading, AdminPager, AdminStatus, adminStyles } from '../../../../components/admin/AdminUI';
import { Text } from '../../../../components/ui/Text';
import { useAdminQuery } from '../../../../features/admin/useAdminQuery';
import { formatVnd } from '../../../../types/shop';

export default function ProductsPage() { return <AdminCatalogGuard><ProductsList /></AdminCatalogGuard>; }
function ProductsList() {
  const router = useRouter();
  const [draft, setDraft] = useState(''), [search, setSearch] = useState('');
  const [active, setActive] = useState<boolean | null>(null), [offset, setOffset] = useState(0);
  const loader = useCallback(() => getAdminProducts(search, active, offset), [search, active, offset]);
  const query = useAdminQuery(loader, JSON.stringify(['products', search, active, offset]));
  function submit() { setSearch(draft.trim()); setOffset(0); }
  return <View style={adminStyles.page}>
    <AdminHeading title="Sản phẩm" description="Quản lý danh mục, giá, biến thể và ảnh dùng chung toàn hệ thống.">
      <AdminButton title="Thêm sản phẩm" primary onPress={() => router.push('/admin/products/new' as Href)} />
    </AdminHeading>
    <View style={adminStyles.row}><TextInput accessibilityLabel="Tìm sản phẩm hoặc SKU" placeholder="Tìm tên, mã sản phẩm hoặc SKU" value={draft}
      onChangeText={setDraft} onSubmitEditing={submit} style={adminStyles.search} /><AdminButton title="Tìm kiếm" primary onPress={submit} />
      <AdminButton title="Làm mới" disabled={query.loading} onPress={query.retry} /></View>
    <View style={adminStyles.row}>{[{ value: null, label: 'Tất cả' }, { value: true, label: 'Đang kinh doanh' }, { value: false, label: 'Ngừng kinh doanh' }].map(item =>
      <AdminButton key={item.label} title={item.label} primary={active === item.value} onPress={() => { setActive(item.value); setOffset(0); }} />)}</View>
    <View style={adminStyles.panel}>
      <AdminStatus loading={query.loading} error={query.error} retry={query.retry}
        empty={query.data && !query.data.items.length ? 'Không có sản phẩm phù hợp.' : undefined} />
      {!!query.data?.items.length && <ScrollView horizontal><View style={{ minWidth: 1050, flex: 1 }}>
        <View style={adminStyles.tableHeader}>{[['Sản phẩm', 360], ['Danh mục', 180], ['Giá bán', 170], ['SKU', 130], ['Trạng thái', 200]].map(([label, width]) =>
          <View key={String(label)} style={[adminStyles.cell, { width: Number(width) }]}><Text style={adminStyles.headerText}>{label}</Text></View>)}</View>
        {query.data.items.map(product => {
          const url = imageUrl(product.image_path);
          return <Pressable key={product.id} accessibilityRole="link" accessibilityLabel={'Sửa ' + product.code}
            onPress={() => router.push(('/admin/products/' + product.id + '/edit') as Href)} style={adminStyles.tableRow}>
            <View style={[adminStyles.cell, { width: 360, flexDirection: 'row', gap: 14, alignItems: 'center' }]}>
              {url ? <Image source={{ uri: url }} style={{ width: 48, height: 60, borderRadius: 7, backgroundColor: '#F0F3F9' }} />
                : <View style={{ width: 48, height: 60, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F0F3F9', borderRadius: 7 }}><Ionicons name="image-outline" size={22} color="#8190A8" /></View>}
              <View style={{ flex: 1, gap: 4 }}><Text style={[adminStyles.cellText, { fontWeight: '600' }]}>{product.name}</Text><Text style={adminStyles.description}>{product.code}</Text></View>
            </View>
            <View style={[adminStyles.cell, { width: 180 }]}><Text style={adminStyles.cellText}>{product.category_name}</Text></View>
            <View style={[adminStyles.cell, { width: 170 }]}><Text style={adminStyles.cellText}>{formatVnd(product.sale_price ?? product.base_price)}</Text>
              {product.sale_price != null && <Text style={[adminStyles.description, { textDecorationLine: 'line-through' }]}>{formatVnd(product.base_price)}</Text>}</View>
            <View style={[adminStyles.cell, { width: 130 }]}><Text style={adminStyles.cellText}>{product.active_variant_count}/{product.variant_count} đang bán</Text></View>
            <View style={[adminStyles.cell, { width: 200 }]}><Text style={{ fontSize: 14, color: product.is_active ? '#176644' : '#8D5261' }}>{product.is_active ? 'Đang kinh doanh' : 'Ngừng kinh doanh'}</Text></View>
          </Pressable>;
        })}
      </View></ScrollView>}
      {query.data && <AdminPager offset={offset} total={query.data.total} count={query.data.items.length} loading={query.loading} onChange={setOffset} />}
    </View>
    <Text style={adminStyles.description}>Ngừng kinh doanh giữ lại sản phẩm, SKU, tồn kho và đơn hàng đã phát sinh.</Text>
  </View>;
}
