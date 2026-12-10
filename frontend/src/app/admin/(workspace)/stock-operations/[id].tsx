import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { View } from 'react-native';
import { confirmStockOperation, getStockOperation } from '../../../../api/stockOperationsApi';
import { adminErrorMessage } from '../../../../api/adminWorkspaceApi';
import { AdminButton, AdminHeading, AdminStatus, adminStyles } from '../../../../components/admin/AdminUI';
import { Text } from '../../../../components/ui/Text';
import { useAdmin } from '../../../../features/admin/AdminContext';
import { useAdminQuery } from '../../../../features/admin/useAdminQuery';
import { confirmAction } from '../../../../lib/feedback';
import { orderDate } from '../../../../services/admin-orders';
import { operationKindLabels, operationStatusLabels, signedQuantity } from '../../../../services/stock-operations';
import type { StockOperation } from '../../../../types/stock-operations';

export default function StockOperationDetailScreen() {
  const { id: raw } = useLocalSearchParams<{ id: string }>(), id = typeof raw === 'string' ? raw : '';
  const router = useRouter(), { scopeKey } = useAdmin();
  const [notice, setNotice] = useState<{ scope: string; id: string; text: string } | null>(null);
  const loader = useCallback(() => getStockOperation(id), [id]);
  const query = useAdminQuery(loader, 'stock-operation:' + id), receipt = query.data;
  return <View style={adminStyles.page}>
    <AdminHeading title={receipt?.operation_code || 'Chi tiết phiếu kho'} description="Đối chiếu lý do và SKU. Số giảm không được vượt lượng chưa giữ cho đơn hàng.">
      <AdminButton title="Danh sách phiếu" onPress={() => router.push('/admin/stock-operations' as Href)} />
      <AdminButton title="Tải phiếu" disabled={query.loading} onPress={query.retry} />
    </AdminHeading>
    {notice?.scope === scopeKey && notice.id === id && <Text accessibilityLiveRegion="polite" style={{ color: '#176644' }}>{notice.text}</Text>}
    <AdminStatus loading={query.loading} error={query.error} retry={query.retry} />
    {receipt && <>
      <View style={[adminStyles.panel, { padding: 20, gap: 12 }]}>
        <Text style={adminStyles.panelTitle}>{operationKindLabels[receipt.kind] + ' · ' + operationStatusLabels[receipt.status]}</Text>
        <Text style={adminStyles.cellText}>{receipt.branch_code + ' · ' + receipt.branch_name}</Text>
        {!!receipt.reason && <Text style={adminStyles.cellText}>{'Lý do: ' + receipt.reason}</Text>}
        <Text style={adminStyles.description}>{'Người lập: ' + receipt.created_by_name + ' (' + (receipt.created_by_role === 'admin' ? 'Admin' : 'Nhân viên') + ')'}</Text>
        <Text style={adminStyles.description}>{'Thời điểm lập: ' + orderDate(receipt.created_at)}</Text>
        {receipt.confirmed_at && <>
          <Text style={adminStyles.description}>{'Người xác nhận: ' + receipt.confirmed_by_name + ' (' + (receipt.confirmed_by_role === 'admin' ? 'Admin' : 'Nhân viên') + ')'}</Text>
          <Text style={adminStyles.description}>{'Thời điểm xác nhận: ' + orderDate(receipt.confirmed_at)}</Text>
        </>}
      </View>
      <View style={[adminStyles.panel, { padding: 20, gap: 16 }]}>
        <Text style={adminStyles.panelTitle}>Chi tiết biến động tồn</Text>
        {receipt.items.map(item => <View key={item.id} style={{ paddingVertical: 12, gap: 6, borderBottomWidth: 1, borderBottomColor: '#EDF1F7' }}>
          <Text style={adminStyles.cellText}>{item.product_name}</Text>
          <Text style={adminStyles.description}>{item.sku + ' · ' + item.color_name + ' · Size ' + item.size}</Text>
          <Text style={{ color: item.delta < 0 ? '#B32642' : '#176644', fontWeight: '700' }}>{'Thay đổi: ' + signedQuantity(item.delta)}</Text>
          {item.quantity_before !== null && <Text style={adminStyles.cellText}>{'Tồn thực tế: ' + item.quantity_before + ' → ' + item.quantity_after}</Text>}
          {item.reserved_at_confirmation !== null && <Text style={adminStyles.description}>{'Đang giữ khi xác nhận: ' + item.reserved_at_confirmation + ' (giữ nguyên)'}</Text>}
        </View>)}
        <Text style={adminStyles.panelTitle}>{'Tổng biến động: ' + signedQuantity(receipt.items.reduce((sum, item) => sum + item.delta, 0))}</Text>
      </View>
      {receipt.status === 'draft' ? <ConfirmStockOperation key={scopeKey + ':' + receipt.id} receipt={receipt} onReload={query.retry} onChanged={repeated => {
        setNotice({ scope: scopeKey, id, text: repeated ? 'Phiếu đã được xác nhận trước đó. Tồn kho không thay đổi thêm lần nữa.' : 'Đã xác nhận phiếu và ghi lịch sử biến động tồn.' });
        query.retry();
      }} /> : <Text style={adminStyles.description}>Phiếu đã xác nhận và được giữ để đối chiếu. Xác nhận lại không thay đổi tồn lần nữa.</Text>}
    </>}
  </View>;
}
function ConfirmStockOperation({ receipt, onChanged, onReload }: { receipt: StockOperation; onChanged: (repeated: boolean) => void; onReload: () => void }) {
  const { refresh } = useAdmin();
  const [busy, setBusy] = useState(false), [failure, setFailure] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const lock = useRef(false), mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  async function confirm() {
    if (lock.current) return;
    lock.current = true; setFailure('');
    try {
      if (!uncertain && !await confirmAction('Xác nhận phiếu kho', receipt.operation_code + ' · ' + receipt.branch_name +
        '\nThay đổi tồn theo ' + receipt.items.length + ' SKU trong phiếu. Xác nhận đã đối chiếu số lượng và lý do?', 'Xác nhận')) return;
      if (!mounted.current) return;
      setBusy(true);
      const result = await confirmStockOperation(receipt.id);
      if (mounted.current) onChanged(result.repeated);
    } catch (error) {
      if (!mounted.current) return;
      setFailure(adminErrorMessage(error));
      setUncertain(!/INVALID_STOCK_DOCUMENT|INSUFFICIENT_FREE_STOCK|FORBIDDEN|NOT_AUTHENTICATED|STOCK_DOCUMENT_NOT_FOUND|22003|integer out of range/.test(String(error)));
      if (/FORBIDDEN|NOT_AUTHENTICATED|permission denied/.test(String(error))) void refresh();
    } finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  return <View style={[adminStyles.panel, { padding: 20, gap: 16 }]}>
    <Text style={adminStyles.panelTitle}>Xác nhận phiếu kho</Text>
    <Text style={adminStyles.description}>Phiếu đang chờ xác nhận, chưa thay đổi tồn. Chỉ xác nhận sau khi đối chiếu thực tế và lý do.</Text>
    {!!failure && <Text accessibilityRole="alert" style={{ color: '#B32642' }}>{failure}</Text>}
    {uncertain && <Text style={adminStyles.description}>Chưa xác định được kết quả. Thử lại phiếu này an toàn; hệ thống chỉ xử lý mỗi phiếu một lần.</Text>}
    <AdminButton primary title={busy ? 'Đang xác nhận…' : uncertain ? 'Thử lại xác nhận' : 'Xác nhận phiếu kho'} disabled={busy} onPress={() => { void confirm(); }} />
    <AdminButton title="Tải trạng thái phiếu" disabled={busy} onPress={onReload} />
  </View>;
}
