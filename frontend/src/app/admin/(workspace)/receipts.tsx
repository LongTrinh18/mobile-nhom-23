import { useCallback, useState } from 'react';
import { useRouter, type Href } from 'expo-router';
import { Pressable, TextInput, View } from 'react-native';
import { getStockReceipts } from '../../../api/stockReceiptsApi';
import { AdminButton, AdminHeading, AdminPager, AdminStatus, adminStyles } from '../../../components/admin/AdminUI';
import { AdminSelect } from '../../../components/admin/AdminSelect';
import { Text } from '../../../components/ui/Text';
import { useAdmin } from '../../../features/admin/AdminContext';
import { useAdminQuery } from '../../../features/admin/useAdminQuery';
import { orderDate } from '../../../services/admin-orders';
import { receiptLabels } from '../../../services/stock-receipts';

export default function ReceiptsScreen() {
  const router = useRouter(), { branchId, scopeKey } = useAdmin();
  const [draft, setDraft] = useState(''), [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState({ scopeKey, offset: 0 });
  if (page.scopeKey !== scopeKey) setPage({ scopeKey, offset: 0 });
  const offset = page.scopeKey === scopeKey ? page.offset : 0;
  const setOffset = (value: number) => setPage({ scopeKey, offset: value });
  const loader = useCallback(() => getStockReceipts({ branchId, search, status, offset }), [branchId, search, status, offset]);
  const query = useAdminQuery(loader, JSON.stringify(['receipts', search, status, offset]));
  return <View style={adminStyles.page}>
    <AdminHeading title="Phiếu nhập kho" description="Lập phiếu trước, chỉ cộng tồn thực tế khi xác nhận. Phiếu đã lập được giữ để đối chiếu.">
      <AdminButton title="Lập phiếu nhập" primary onPress={() => router.push('/admin/receipts/new' as Href)} />
      <AdminButton title="Làm mới" disabled={query.loading} onPress={query.retry} />
    </AdminHeading>
    <View style={[adminStyles.panel, { padding: 20, gap: 16 }]}>
      <View style={adminStyles.row}><TextInput accessibilityLabel="Tìm phiếu nhập" placeholder="Mã phiếu, SKU, người lập hoặc ghi chú"
        value={draft} onChangeText={setDraft} maxLength={200} style={[adminStyles.search, { minWidth: 160 }]}
        onSubmitEditing={() => { setSearch(draft.trim()); setOffset(0); }} />
        <AdminButton title="Tìm phiếu" onPress={() => { setSearch(draft.trim()); setOffset(0); }} />
      </View>
      <AdminSelect label="Trạng thái phiếu" value={status} options={[{ value: 'all', label: 'Tất cả trạng thái' },
        { value: 'draft', label: receiptLabels.draft }, { value: 'confirmed', label: receiptLabels.confirmed }]}
        onChange={value => { setStatus(value || 'all'); setOffset(0); }} />
    </View>
    <AdminStatus loading={query.loading} error={query.error} retry={query.retry}
      empty={query.data && !query.data.items.length ? 'Chưa có phiếu nhập phù hợp.' : undefined} />
    {query.data && <View style={{ gap: 12 }}>{query.data.items.map(receipt => <Pressable key={receipt.id} accessibilityRole="button"
      accessibilityLabel={'Mở phiếu ' + receipt.receipt_code} onPress={() => router.push(('/admin/receipts/' + receipt.id) as Href)}
      style={[adminStyles.panel, { padding: 20, gap: 8 }]}>
      <View style={[adminStyles.row, { justifyContent: 'space-between' }]}><Text style={adminStyles.panelTitle}>{receipt.receipt_code}</Text>
        <Text style={{ color: receipt.status === 'confirmed' ? '#176644' : '#2858B7', fontWeight: '600' }}>{receiptLabels[receipt.status]}</Text></View>
      <Text style={adminStyles.cellText}>{receipt.branch_code + ' · ' + receipt.branch_name}</Text>
      <Text style={adminStyles.cellText}>{receipt.item_count + ' SKU · Tổng nhập: ' + receipt.total_quantity}</Text>
      <Text style={adminStyles.description}>{'Lập: ' + receipt.created_by_name + ' · ' + orderDate(receipt.created_at)}</Text>
      {receipt.confirmed_at && <Text style={adminStyles.description}>{'Xác nhận: ' + receipt.confirmed_by_name + ' · ' + orderDate(receipt.confirmed_at)}</Text>}
      {!!receipt.note && <Text numberOfLines={2} style={adminStyles.description}>{receipt.note}</Text>}
    </Pressable>)}
      <AdminPager total={query.data.total} count={query.data.items.length} offset={offset} loading={query.loading} onChange={setOffset} />
    </View>}
  </View>;
}
