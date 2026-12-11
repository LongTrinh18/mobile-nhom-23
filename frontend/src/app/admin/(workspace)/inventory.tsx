import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import { getAdminInventory } from '../../../api/adminWorkspaceApi';
import { AdminButton, AdminHeading, AdminPager, AdminStatus, adminStyles } from '../../../components/admin/AdminUI';
import { AdminSelect } from '../../../components/admin/AdminSelect';
import { Text } from '../../../components/ui/Text';
import { useAdmin } from '../../../features/admin/AdminContext';
import { useAdminQuery } from '../../../features/admin/useAdminQuery';
import { inventoryNumber, inventorySaleOptions, inventoryStatus, inventoryStockOptions } from '../../../services/admin-inventory';
import type { AdminInventoryRow, InventorySaleFilter, InventoryStockFilter } from '../../../types/admin';

const columns = [
  { title: 'Chi nhánh', width: 200 }, { title: 'Sản phẩm / SKU', width: 350 },
  { title: 'Tồn thực tế', width: 120 }, { title: 'Đang giữ', width: 120 },
  { title: 'Có thể bán', width: 130 }, { title: 'Trạng thái', width: 190 },
];
export default function AdminInventoryScreen() {
  const { branchId, context, scopeKey } = useAdmin();
  const { width } = useWindowDimensions();
  const [draft, setDraft] = useState(''), [search, setSearch] = useState('');
  const [stockFilter, setStockFilter] = useState<InventoryStockFilter>('all');
  const [saleFilter, setSaleFilter] = useState<InventorySaleFilter>('all');
  const [page, setPage] = useState({ scopeKey, offset: 0 });
  // Reset before rendering a new scope, including a return to a previously selected branch.
  if (page.scopeKey !== scopeKey) setPage({ scopeKey, offset: 0 });
  const offset = page.scopeKey === scopeKey ? page.offset : 0;
  const setOffset = (value: number) => setPage({ scopeKey, offset: value });
  const loader = useCallback(() => getAdminInventory({ branchId, search, offset, stockFilter, saleFilter }),
    [branchId, search, offset, stockFilter, saleFilter]);
  const query = useAdminQuery(loader, JSON.stringify(['inventory', search, stockFilter, saleFilter, offset]));
  const totals = query.data?.totals;
  const scope = branchId ? context?.branches.find(branch => branch.id === branchId)?.name : 'Toàn hệ thống';
  const filtered = Boolean(search || stockFilter !== 'all' || saleFilter !== 'all');
  function submit() { setSearch(draft.trim()); setOffset(0); }
  function clear() { setDraft(''); setSearch(''); setStockFilter('all'); setSaleFilter('all'); setOffset(0); }
  return <View style={[adminStyles.page, { gap: 18 }]}>
    <AdminHeading title="Tồn kho chi nhánh" description={(context?.role === 'admin' ? 'Phạm vi: ' : 'Chi nhánh được phân công: ') + (scope ?? 'Chi nhánh được phân công')}>
      <AdminButton title="Làm mới" disabled={query.loading} onPress={query.retry} />
    </AdminHeading>
    <View style={[adminStyles.panel, styles.filterPanel]}>
      <View style={adminStyles.row}><TextInput accessibilityLabel="Tìm SKU hoặc tên sản phẩm" placeholder="Tìm SKU, mã, tên sản phẩm, màu hoặc size"
        value={draft} onChangeText={setDraft} onSubmitEditing={submit} maxLength={200}
        style={[adminStyles.search, { minWidth: 180 }]} placeholderTextColor="#7D8BA1" />
        <AdminButton title="Tìm sản phẩm" primary onPress={submit} />
      </View>
      <View style={styles.filters}>
        <View style={styles.filter}><AdminSelect label="Mức tồn kho" value={stockFilter} options={inventoryStockOptions}
          onChange={value => { setStockFilter((value || 'all') as InventoryStockFilter); setOffset(0); }} /></View>
        <View style={styles.filter}><AdminSelect label="Tình trạng kinh doanh" value={saleFilter} options={inventorySaleOptions}
          onChange={value => { setSaleFilter((value || 'all') as InventorySaleFilter); setOffset(0); }} /></View>
        {filtered && <AdminButton title="Xóa bộ lọc" onPress={clear} />}
      </View>
    </View>
    {totals && <View style={{ gap: 10 }}>
      <View style={styles.metrics}>
        {[
          { title: 'Tồn thực tế', value: totals.quantity, color: '#1D63F0', background: '#E9F0FF' },
          { title: 'Đang giữ', value: totals.reserved_quantity, color: '#9D6511', background: '#FFF3DF' },
          { title: 'Có thể bán', value: totals.sellable_quantity, color: '#176644', background: '#E5F7EE' },
        ].map(metric => <View key={metric.title} style={[adminStyles.panel, styles.metric]}>
          <View style={[styles.metricAccent, { backgroundColor: metric.background }]}><Text style={{ fontSize: 14, fontWeight: '600', color: metric.color }}>{metric.title}</Text></View>
          <Text accessibilityLabel={metric.title + ': ' + metric.value} style={[styles.metricValue, { color: metric.color }]}>{inventoryNumber(metric.value)}</Text>
        </View>)}
      </View>
      <Text style={adminStyles.description}>Tổng số lượng của toàn bộ kết quả đang lọc, bao gồm các trang chưa hiển thị.</Text>
    </View>}
    <View style={styles.explanation}>
      <Text style={styles.formula}>Có thể bán = Tồn thực tế − Đang giữ</Text>
      <Text style={adminStyles.description}>Số có thể bán bằng 0 nếu chi nhánh, sản phẩm hoặc SKU ngừng kinh doanh; tồn thực tế vẫn được giữ nguyên.</Text>
    </View>
    <View style={adminStyles.panel}>
      <View style={styles.resultsHeading}>
        <Text style={adminStyles.panelTitle}>Chi tiết tồn kho</Text>
        {query.data && <Text style={adminStyles.description}>{'Cập nhật lúc ' + new Date(query.data.generated_at).toLocaleTimeString('vi-VN',
          { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' }) + ' (UTC+7)'}</Text>}
      </View>
      <AdminStatus loading={query.loading} error={query.error} retry={query.retry}
        empty={query.data && !query.data.items.length ? 'Không có tồn kho phù hợp với bộ lọc và phạm vi hiện tại.' : undefined} />
      {!!query.data?.items.length && (width >= 900 ? <InventoryTable items={query.data.items} />
        : <View style={styles.mobileRows}>{query.data.items.map(row => <InventoryCard key={row.branch_id + ':' + row.variant_id} row={row} />)}</View>)}
      {query.data && <AdminPager offset={offset} total={query.data.total} count={query.data.items.length}
        loading={query.loading} onChange={setOffset} />}
    </View>
    <Text style={adminStyles.description}>Số lượng được đọc từ hệ thống. Việc giữ hàng, hoàn giữ và nhập hàng do nghiệp vụ đơn hàng/kho cập nhật.</Text>
  </View>;
}

function InventoryBadge({ row }: { row: AdminInventoryRow }) {
  const state = inventoryStatus(row);
  return <View style={[adminStyles.badge, { backgroundColor: state.background }]}><Text style={{ fontSize: 14, lineHeight: 21, color: state.color }}>{state.label}</Text></View>;
}
function InventoryTable({ items }: { items: AdminInventoryRow[] }) {
  return <ScrollView horizontal showsHorizontalScrollIndicator><View>
    <View style={adminStyles.tableHeader}>{columns.map((column, index) => <View key={column.title} style={[adminStyles.cell, { width: column.width }]}>
      <Text style={[adminStyles.headerText, index >= 2 && index <= 4 && { textAlign: 'right' }]}>{column.title}</Text></View>)}</View>
    {items.map(row => <View key={row.branch_id + ':' + row.variant_id} style={adminStyles.tableRow}>
      <View style={[adminStyles.cell, { width: columns[0].width, gap: 5 }]}>
        <Text style={adminStyles.cellText}>{row.branch_name}</Text><Text style={adminStyles.description}>{row.branch_code}</Text>
      </View>
      <View style={[adminStyles.cell, { width: columns[1].width, gap: 4 }]}>
        <Text style={[adminStyles.cellText, { fontWeight: '600' }]}>{row.product_name}</Text>
        <Text style={adminStyles.description}>{row.sku}</Text>
        <Text style={adminStyles.description}>{row.product_code + ' · ' + row.color_name + ' · ' + row.size}</Text>
      </View>
      {[row.quantity, row.reserved_quantity, row.sellable_quantity].map((value, index) => <View key={index}
        style={[adminStyles.cell, { width: columns[index + 2].width }]}>
        <Text style={[styles.cellNumber, index === 2 && { fontWeight: '700', color: row.sellable_quantity > 0 ? '#176644' : '#8D5261' }]}>{inventoryNumber(value)}</Text>
      </View>)}
      <View style={[adminStyles.cell, { width: columns[5].width }]}><InventoryBadge row={row} /></View>
    </View>)}
  </View></ScrollView>;
}
function InventoryCard({ row }: { row: AdminInventoryRow }) {
  return <View style={styles.mobileCard}>
    <View style={styles.cardHeading}><Text style={styles.branchText}>{row.branch_code + ' · ' + row.branch_name}</Text><InventoryBadge row={row} /></View>
    <Text style={[adminStyles.cellText, { fontWeight: '600' }]}>{row.product_name}</Text>
    <Text style={adminStyles.description}>{row.sku}</Text>
    <Text style={adminStyles.description}>{row.color_name + ' · ' + row.size}</Text>
    <View style={styles.cardNumbers}>{[
      ['Tồn thực tế', row.quantity], ['Đang giữ', row.reserved_quantity], ['Có thể bán', row.sellable_quantity],
    ].map(([label, value], index) => <View key={String(label)} style={styles.cardNumber}>
      <Text style={adminStyles.description}>{label}</Text>
      <Text style={[styles.cardValue, index === 2 && { color: row.sellable_quantity > 0 ? '#176644' : '#8D5261' }]}>{inventoryNumber(Number(value))}</Text>
    </View>)}</View>
  </View>;
}
const styles = StyleSheet.create({
  filterPanel: { padding: 16, gap: 14 }, filters: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', gap: 16 },
  filter: { flex: 1, minWidth: 180 }, metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 18 },
  metric: { flex: 1, minWidth: 210, padding: 16, gap: 8 }, metricAccent: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 7, borderRadius: 8 },
  metricValue: { fontSize: 28, lineHeight: 36, fontWeight: '700' }, explanation: { padding: 12, gap: 4, backgroundColor: '#EDF3FF', borderRadius: 12 },
  formula: { fontSize: 16, lineHeight: 24, fontWeight: '600', color: '#2858B7' },
  resultsHeading: { paddingHorizontal: 20, paddingVertical: 18, gap: 6 }, cellNumber: { fontSize: 16, lineHeight: 24, color: '#263A59', textAlign: 'right' },
  mobileRows: { gap: 14, paddingHorizontal: 14 }, mobileCard: { borderWidth: 1, borderColor: '#E3E9F3', borderRadius: 12, padding: 14, gap: 8 },
  cardHeading: { gap: 8 }, branchText: { fontSize: 14, lineHeight: 21, color: '#2858B7', fontWeight: '600' },
  cardNumbers: { flexDirection: 'row', marginTop: 8, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#EDF1F7', gap: 8 },
  cardNumber: { flex: 1, minWidth: 0, gap: 6 }, cardValue: { fontSize: 22, lineHeight: 30, color: '#263A59', fontWeight: '600' },
});
