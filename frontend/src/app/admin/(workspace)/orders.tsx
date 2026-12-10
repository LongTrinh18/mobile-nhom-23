import { useCallback, useState } from 'react';
import { useRouter, type Href } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import { getAdminOrders } from '../../../api/adminWorkspaceApi';
import { AdminButton, AdminHeading, AdminPager, AdminStatus, OrderBadge, adminStyles, orderLabels } from '../../../components/admin/AdminUI';
import { AdminSelect } from '../../../components/admin/AdminSelect';
import { Text } from '../../../components/ui/Text';
import { useAdmin } from '../../../features/admin/AdminContext';
import { useAdminQuery } from '../../../features/admin/useAdminQuery';
import { fulfillmentLabels, orderDate } from '../../../services/admin-orders';
import type { AdminOrderRow } from '../../../types/admin';
import { formatVnd } from '../../../types/shop';

const widths = [195, 210, 190, 170, 170, 155];
const headers = ['Mã đơn / Ngày tạo', 'Người nhận', 'Chi nhánh', 'Trạng thái', 'Cách nhận', 'Tổng tiền'];
export default function AdminOrdersScreen() {
  const { branchId, scopeKey, context } = useAdmin();
  const { width } = useWindowDimensions();
  const router = useRouter();
  const [draft, setDraft] = useState(''), [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [fulfillment, setFulfillment] = useState<'all' | 'pickup' | 'delivery'>('all');
  const [page, setPage] = useState({ scopeKey, offset: 0 });
  if (page.scopeKey !== scopeKey) setPage({ scopeKey, offset: 0 });
  const offset = page.scopeKey === scopeKey ? page.offset : 0;
  const setOffset = (value: number) => setPage({ scopeKey, offset: value });
  const loader = useCallback(() => getAdminOrders({ branchId, search, status, fulfillment, offset }), [branchId, search, status, fulfillment, offset]);
  const query = useAdminQuery(loader, JSON.stringify(['orders', search, status, fulfillment, offset]));
  const scope = branchId ? context?.branches.find(branch => branch.id === branchId)?.name : 'Toàn hệ thống';
  function submit() { setSearch(draft.trim()); setOffset(0); }
  function open(order: AdminOrderRow) { router.push(('/admin/orders/' + order.id) as Href); }
  function clear() { setDraft(''); setSearch(''); setStatus('all'); setFulfillment('all'); setOffset(0); }
  return <View style={[adminStyles.page, { gap: 20 }]}>
    <AdminHeading title="Đơn hàng" description={'Phạm vi: ' + (scope ?? 'Chi nhánh được phân công') + ' · Giờ Việt Nam (UTC+7)'}>
      <AdminButton title="Làm mới" disabled={query.loading} onPress={query.retry} />
    </AdminHeading>
    <View style={[adminStyles.panel, styles.filters]}>
      <View style={adminStyles.row}>
        <TextInput accessibilityLabel="Tìm đơn hàng" placeholder="Mã đơn, tên hoặc số điện thoại người nhận" value={draft} onChangeText={setDraft}
          onSubmitEditing={submit} maxLength={200} style={[adminStyles.search, { minWidth: 180 }]} placeholderTextColor="#7D8BA1" />
        <AdminButton title="Tìm đơn" primary onPress={submit} />
      </View>
      <View style={styles.filterRow}>
        <View style={styles.filter}><AdminSelect label="Trạng thái đơn" value={status} options={[{ value: 'all', label: 'Tất cả trạng thái' },
          ...Object.entries(orderLabels).map(([value, label]) => ({ value, label }))]} onChange={value => { setStatus(value || 'all'); setOffset(0); }} /></View>
        <View style={styles.filter}><AdminSelect label="Cách nhận hàng" value={fulfillment} options={[{ value: 'all', label: 'Tất cả cách nhận' },
          { value: 'pickup', label: fulfillmentLabels.pickup }, { value: 'delivery', label: fulfillmentLabels.delivery }]}
          onChange={value => { setFulfillment((value || 'all') as typeof fulfillment); setOffset(0); }} /></View>
        {(search || status !== 'all' || fulfillment !== 'all') && <AdminButton title="Xóa bộ lọc" onPress={clear} />}
      </View>
    </View>
    <View style={adminStyles.panel}>
      <AdminStatus loading={query.loading} error={query.error} retry={query.retry}
        empty={query.data && !query.data.items.length ? 'Không có đơn hàng phù hợp trong phạm vi của bạn.' : undefined} />
      {!!query.data?.items.length && (width >= 900 ? <ScrollView horizontal><View>
        <View style={adminStyles.tableHeader}>{headers.map((title, index) => <View key={title} style={[adminStyles.cell, { width: widths[index] }]}>
          <Text style={[adminStyles.headerText, index === 5 && { textAlign: 'right' }]}>{title}</Text></View>)}</View>
        {query.data.items.map(order => <Pressable key={order.id} accessibilityRole="button" accessibilityLabel={'Mở đơn ' + order.order_code}
          onPress={() => open(order)} style={({ pressed }) => [adminStyles.tableRow, pressed && { backgroundColor: '#F0F5FF' }]}>
          <View style={[adminStyles.cell, { width: widths[0], gap: 5 }]}><Text style={styles.code}>{order.order_code}</Text><Text style={adminStyles.description}>{orderDate(order.created_at)}</Text></View>
          <View style={[adminStyles.cell, { width: widths[1], gap: 5 }]}><Text style={adminStyles.cellText}>{order.customer_name}</Text><Text style={adminStyles.description}>{order.customer_phone}</Text></View>
          <View style={[adminStyles.cell, { width: widths[2], gap: 5 }]}><Text style={adminStyles.cellText}>{order.branch_name}</Text><Text style={adminStyles.description}>{order.branch_code}</Text></View>
          <View style={[adminStyles.cell, { width: widths[3] }]}><OrderBadge status={order.status} /></View>
          <View style={[adminStyles.cell, { width: widths[4] }]}><Text style={[adminStyles.cellText, { color: order.fulfillment_type === 'pickup' ? '#2858B7' : '#7047CB' }]}>{fulfillmentLabels[order.fulfillment_type]}</Text></View>
          <View style={[adminStyles.cell, { width: widths[5] }]}><Text style={[styles.amount, { textAlign: 'right' }]}>{formatVnd(order.total_amount)}</Text></View>
        </Pressable>)}
      </View></ScrollView> : <View style={styles.cards}>{query.data.items.map(order => <Pressable key={order.id} accessibilityRole="button"
        accessibilityLabel={'Mở đơn ' + order.order_code} onPress={() => open(order)} style={styles.card}>
        <View style={adminStyles.row}><Text style={styles.code}>{order.order_code}</Text><OrderBadge status={order.status} /></View>
        <Text style={adminStyles.description}>{orderDate(order.created_at)}</Text><Text style={adminStyles.cellText}>{order.customer_name}</Text>
        <Text style={adminStyles.description}>{order.customer_phone}</Text><Text style={adminStyles.description}>{order.branch_name}</Text>
        <Text style={adminStyles.cellText}>{fulfillmentLabels[order.fulfillment_type]}</Text><Text style={styles.amount}>{formatVnd(order.total_amount)}</Text>
      </Pressable>)}</View>)}
      {query.data && <AdminPager offset={offset} total={query.data.total} count={query.data.items.length} loading={query.loading} onChange={setOffset} />}
    </View>
  </View>;
}
const styles = StyleSheet.create({
  filters: { padding: 16, gap: 16 }, filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, alignItems: 'flex-end' },
  filter: { flex: 1, minWidth: 180 }, code: { fontSize: 15, lineHeight: 23, color: '#1D63F0', fontWeight: '600' },
  amount: { fontSize: 16, lineHeight: 24, fontWeight: '600', color: '#263A59' },
  cards: { padding: 14, gap: 14 }, card: { borderWidth: 1, borderColor: '#E3E9F3', borderRadius: 12, padding: 16, gap: 8 },
});
