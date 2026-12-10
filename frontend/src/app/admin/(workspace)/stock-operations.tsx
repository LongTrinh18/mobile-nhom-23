import { useCallback, useState } from 'react';
import { useRouter, type Href } from 'expo-router';
import { Pressable, TextInput, View } from 'react-native';
import { getStockOperations } from '../../../api/stockOperationsApi';
import { AdminButton, AdminHeading, AdminPager, AdminStatus, adminStyles } from '../../../components/admin/AdminUI';
import { AdminSelect } from '../../../components/admin/AdminSelect';
import { Text } from '../../../components/ui/Text';
import { useAdmin } from '../../../features/admin/AdminContext';
import { useAdminQuery } from '../../../features/admin/useAdminQuery';
import { orderDate } from '../../../services/admin-orders';
import { operationKindLabels, operationStatusLabels, signedQuantity } from '../../../services/stock-operations';

export default function StockOperationsScreen() {
  const router = useRouter(), { branchId, scopeKey } = useAdmin();
  const [draft, setDraft] = useState(''), [search, setSearch] = useState('');
  const [status, setStatus] = useState('all'), [kind, setKind] = useState('all');
  const [page, setPage] = useState({ scopeKey, offset: 0 });
  if (page.scopeKey !== scopeKey) setPage({ scopeKey, offset: 0 });
  const offset = page.scopeKey === scopeKey ? page.offset : 0;
  const setOffset = (value: number) => setPage({ scopeKey, offset: value });
  const loader = useCallback(() => getStockOperations({ branchId, search, status, kind, offset }), [branchId, search, status, kind, offset]);
  const query = useAdminQuery(loader, JSON.stringify(['stock-operations', search, status, kind, offset]));
  return <View style={adminStyles.page}>
    <AdminHeading title="Xuất kho và điều chỉnh" description="Lập phiếu có lý do; chỉ thay đổi tồn khi xác nhận. Lịch sử giữ nguyên số trước và sau.">
      <AdminButton title="Lập phiếu kho" primary onPress={() => router.push('/admin/stock-operations/new' as Href)} />
      <AdminButton title="Làm mới" disabled={query.loading} onPress={query.retry} />
    </AdminHeading>
    <View style={[adminStyles.panel, { padding: 20, gap: 16 }]}>
      <View style={adminStyles.row}><TextInput accessibilityLabel="Tìm phiếu kho" placeholder="Mã phiếu, SKU, người lập hoặc lý do"
        value={draft} onChangeText={setDraft} maxLength={200} style={[adminStyles.search, { minWidth: 160 }]}
        onSubmitEditing={() => { setSearch(draft.trim()); setOffset(0); }} />
        <AdminButton title="Tìm phiếu" onPress={() => { setSearch(draft.trim()); setOffset(0); }} />
      </View>
      <AdminSelect label="Loại phiếu" value={kind} options={[{ value: 'all', label: 'Tất cả loại phiếu' }, { value: 'issue', label: 'Xuất kho' }, { value: 'adjustment', label: 'Điều chỉnh tồn' }]} onChange={value => { setKind(value || 'all'); setOffset(0); }} />
      <AdminSelect label="Trạng thái phiếu" value={status} options={[{ value: 'all', label: 'Tất cả trạng thái' },
        { value: 'draft', label: operationStatusLabels.draft }, { value: 'confirmed', label: operationStatusLabels.confirmed }]}
        onChange={value => { setStatus(value || 'all'); setOffset(0); }} />
    </View>
    <AdminStatus loading={query.loading} error={query.error} retry={query.retry}
      empty={query.data && !query.data.items.length ? 'Chưa có phiếu kho phù hợp.' : undefined} />
    {query.data && <View style={{ gap: 12 }}>{query.data.items.map(receipt => <Pressable key={receipt.id} accessibilityRole="button"
      accessibilityLabel={'Mở phiếu ' + receipt.operation_code} onPress={() => router.push(('/admin/stock-operations/' + receipt.id) as Href)}
      style={[adminStyles.panel, { padding: 20, gap: 8 }]}>
      <View style={[adminStyles.row, { justifyContent: 'space-between' }]}><Text style={adminStyles.panelTitle}>{receipt.operation_code}</Text>
        <Text style={{ color: receipt.status === 'confirmed' ? '#176644' : '#2858B7', fontWeight: '600' }}>{operationStatusLabels[receipt.status]}</Text></View>
      <Text style={adminStyles.cellText}>{receipt.branch_code + ' · ' + receipt.branch_name}</Text>
      <Text style={adminStyles.cellText}>{operationKindLabels[receipt.kind] + ' · ' + receipt.item_count + ' SKU · Biến động: ' + signedQuantity(receipt.total_delta)}</Text>
      <Text style={adminStyles.description}>{'Lập: ' + receipt.created_by_name + ' · ' + orderDate(receipt.created_at)}</Text>
      {receipt.confirmed_at && <Text style={adminStyles.description}>{'Xác nhận: ' + receipt.confirmed_by_name + ' · ' + orderDate(receipt.confirmed_at)}</Text>}
      {!!receipt.reason && <Text numberOfLines={2} style={adminStyles.description}>{receipt.reason}</Text>}
    </Pressable>)}
      <AdminPager total={query.data.total} count={query.data.items.length} offset={offset} loading={query.loading} onChange={setOffset} />
    </View>}
  </View>;
}
