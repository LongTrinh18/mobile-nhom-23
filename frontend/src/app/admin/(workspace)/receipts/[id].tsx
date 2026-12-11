import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { View } from 'react-native';
import { confirmStockReceipt, getStockReceipt } from '../../../../api/stockReceiptsApi';
import { adminErrorMessage } from '../../../../api/adminWorkspaceApi';
import { AdminButton, AdminHeading, AdminStatus, adminStyles } from '../../../../components/admin/AdminUI';
import { Text } from '../../../../components/ui/Text';
import { useAdmin } from '../../../../features/admin/AdminContext';
import { useAdminQuery } from '../../../../features/admin/useAdminQuery';
import { confirmAction } from '../../../../lib/feedback';
import { orderDate } from '../../../../services/admin-orders';
import { receiptLabels } from '../../../../services/stock-receipts';
import type { StockReceipt } from '../../../../types/stock-receipts';

export default function ReceiptDetailScreen() {
  const { id: raw } = useLocalSearchParams<{ id: string }>(), id = typeof raw === 'string' ? raw : '';
  const router = useRouter(), { scopeKey } = useAdmin();
  const [notice, setNotice] = useState<{ scope: string; id: string; text: string } | null>(null);
  const loader = useCallback(() => getStockReceipt(id), [id]);
  const query = useAdminQuery(loader, 'stock-receipt:' + id), receipt = query.data;
  return <View style={adminStyles.page}>
    <AdminHeading title={receipt?.receipt_code || 'Chi tiết phiếu nhập'} description="Đối chiếu SKU và số lượng trước khi xác nhận nhập kho.">
      <AdminButton title="Danh sách phiếu" onPress={() => router.push('/admin/receipts' as Href)} />
      <AdminButton title="Tải phiếu" disabled={query.loading} onPress={query.retry} />
    </AdminHeading>
    {notice?.scope === scopeKey && notice.id === id && <Text accessibilityLiveRegion="polite" style={{ color: '#176644' }}>{notice.text}</Text>}
    <AdminStatus loading={query.loading} error={query.error} retry={query.retry} />
    {receipt && <>
      <View style={[adminStyles.panel, { padding: 20, gap: 12 }]}>
        <Text style={adminStyles.panelTitle}>{receiptLabels[receipt.status]}</Text>
        <Text style={adminStyles.cellText}>{receipt.branch_code + ' · ' + receipt.branch_name}</Text>
        {!!receipt.note && <Text style={adminStyles.cellText}>{'Ghi chú: ' + receipt.note}</Text>}
        <Text style={adminStyles.description}>{'Người lập: ' + receipt.created_by_name + ' (' + (receipt.created_by_role === 'admin' ? 'Admin' : 'Nhân viên') + ')'}</Text>
        <Text style={adminStyles.description}>{'Thời điểm lập: ' + orderDate(receipt.created_at)}</Text>
        {receipt.confirmed_at && <>
          <Text style={adminStyles.description}>{'Người xác nhận: ' + receipt.confirmed_by_name + ' (' + (receipt.confirmed_by_role === 'admin' ? 'Admin' : 'Nhân viên') + ')'}</Text>
          <Text style={adminStyles.description}>{'Thời điểm xác nhận: ' + orderDate(receipt.confirmed_at)}</Text>
        </>}
      </View>
      <View style={[adminStyles.panel, { padding: 20, gap: 16 }]}>
        <Text style={adminStyles.panelTitle}>Hàng nhập kho</Text>
        {receipt.items.map(item => <View key={item.id} style={{ paddingVertical: 12, gap: 6, borderBottomWidth: 1, borderBottomColor: '#EDF1F7' }}>
          <Text style={adminStyles.cellText}>{item.product_name}</Text>
          <Text style={adminStyles.description}>{item.sku + ' · ' + item.color_name + ' · Size ' + item.size}</Text>
          <Text style={{ color: '#15233D', fontWeight: '700' }}>{'Số lượng nhập: ' + item.quantity}</Text>
        </View>)}
        <Text style={adminStyles.panelTitle}>{'Tổng số lượng: ' + receipt.items.reduce((sum, item) => sum + item.quantity, 0)}</Text>
      </View>
      {receipt.status === 'draft' ? <ConfirmReceipt key={scopeKey + ':' + receipt.id} receipt={receipt} onReload={query.retry} onChanged={repeated => {
        setNotice({ scope: scopeKey, id, text: repeated ? 'Phiếu đã được xác nhận trước đó. Tồn kho không cộng thêm lần nữa.' : 'Đã xác nhận phiếu và cộng tồn kho.' });
        query.retry();
      }} /> : <Text style={adminStyles.description}>Phiếu đã xác nhận và được giữ để đối chiếu. Xác nhận lại không cộng tồn lần nữa.</Text>}
    </>}
  </View>;
}
function ConfirmReceipt({ receipt, onChanged, onReload }: { receipt: StockReceipt; onChanged: (repeated: boolean) => void; onReload: () => void }) {
  const { refresh } = useAdmin();
  const [busy, setBusy] = useState(false), [failure, setFailure] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const lock = useRef(false), mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  async function confirm() {
    if (lock.current) return;
    lock.current = true; setFailure('');
    try {
      if (!uncertain && !await confirmAction('Xác nhận nhập kho', receipt.receipt_code + ' · ' + receipt.branch_name +
        '\nCộng tồn thực tế theo số lượng của ' + receipt.items.length + ' SKU trong phiếu. Xác nhận hàng đã được kiểm đếm?', 'Xác nhận nhập')) return;
      if (!mounted.current) return;
      setBusy(true);
      const result = await confirmStockReceipt(receipt.id);
      if (mounted.current) onChanged(result.repeated);
    } catch (error) {
      if (!mounted.current) return;
      setFailure(adminErrorMessage(error));
      setUncertain(!/INVALID_RECEIPT|FORBIDDEN|NOT_AUTHENTICATED|RECEIPT_NOT_FOUND|22003|integer out of range/.test(String(error)));
      if (/FORBIDDEN|NOT_AUTHENTICATED|permission denied/.test(String(error))) void refresh();
    } finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  return <View style={[adminStyles.panel, { padding: 20, gap: 16 }]}>
    <Text style={adminStyles.panelTitle}>Xác nhận nhập kho</Text>
    <Text style={adminStyles.description}>Phiếu đang chờ xác nhận, chưa cộng tồn. Chỉ xác nhận sau khi đối chiếu hàng thực nhận.</Text>
    {!!failure && <Text accessibilityRole="alert" style={{ color: '#B32642' }}>{failure}</Text>}
    {uncertain && <Text style={adminStyles.description}>Chưa xác định được kết quả. Thử lại phiếu này an toàn; hệ thống chỉ cộng tồn một lần.</Text>}
    <AdminButton primary title={busy ? 'Đang xác nhận…' : uncertain ? 'Thử lại xác nhận' : 'Xác nhận nhập kho'} disabled={busy} onPress={() => { void confirm(); }} />
    <AdminButton title="Tải trạng thái phiếu" disabled={busy} onPress={onReload} />
  </View>;
}
