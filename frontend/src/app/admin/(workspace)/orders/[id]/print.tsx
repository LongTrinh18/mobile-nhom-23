import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { Platform, View } from 'react-native';
import { getOrderPrintDocument } from '../../../../../api/orderDocumentsApi';
import { adminErrorMessage } from '../../../../../api/adminWorkspaceApi';
import { AdminButton, AdminHeading, AdminStatus, adminStyles } from '../../../../../components/admin/AdminUI';
import { AdminSelect } from '../../../../../components/admin/AdminSelect';
import { OrderDocumentFrame } from '../../../../../components/admin/OrderDocumentFrame';
import type { OrderDocumentFrameHandle } from '../../../../../components/admin/OrderDocumentFrame.types';
import { Text } from '../../../../../components/ui/Text';
import { useAdmin } from '../../../../../features/admin/AdminContext';
import { useAdminQuery } from '../../../../../features/admin/useAdminQuery';
import { firstParam } from '../../../../../navigation/routes';
import type { OrderDocumentType, OrderPrintDocument } from '../../../../../types/order-documents';

export default function OrderPrintScreen() {
  const params = useLocalSearchParams(), id = firstParam(params.id), router = useRouter();
  const { scopeKey } = useAdmin();
  const [type, setType] = useState<OrderDocumentType>('sale');
  const loader = useCallback(() => getOrderPrintDocument(id, type), [id, type]);
  const query = useAdminQuery(loader, 'order-print:' + id + ':' + type);
  return <View style={adminStyles.page}>
    <AdminHeading title="Phiếu bán hàng và biên nhận" description="Dùng đơn giá đã lưu lúc mua, giảm giá và phí của đơn. Chứng từ nội bộ, không phải hóa đơn điện tử.">
      <AdminButton title="Chi tiết đơn" onPress={() => router.replace(('/admin/orders/' + id) as Href)} />
      <AdminButton title="Tải dữ liệu mới" disabled={query.loading} onPress={query.retry} />
    </AdminHeading>
    <View style={[adminStyles.panel, { padding: 20, gap: 12 }]}>
      <AdminSelect label="Loại chứng từ" value={type} options={[{ value: 'sale', label: 'Phiếu bán hàng' }, { value: 'receipt', label: 'Biên nhận thanh toán' }]}
        onChange={value => setType(value === 'receipt' ? 'receipt' : 'sale')} />
      <Text style={adminStyles.description}>Biên nhận chỉ dành cho đơn đã hoàn tất và đã thanh toán. In lại không thay đổi đơn, thanh toán hoặc tồn kho.</Text>
    </View>
    <AdminStatus loading={query.loading} error={query.error} retry={query.retry} />
    {query.data && <PrintPanel key={scopeKey + ':' + id + ':' + type} document={query.data} reload={query.retry} />}
  </View>;
}
function PrintPanel({ document, reload }: { document: OrderPrintDocument; reload: () => void }) {
  const { refresh } = useAdmin();
  const frame = useRef<OrderDocumentFrameHandle>(null), lock = useRef(false), mounted = useRef(true);
  const [busy, setBusy] = useState(false), [failure, setFailure] = useState(''), [blocked, setBlocked] = useState(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  async function print() {
    if (lock.current) return;
    lock.current = true; setBusy(true); setFailure('');
    try {
      // Recheck authorization, state and amounts immediately before opening the print dialog.
      const fresh = await getOrderPrintDocument(document.order_id, document.document_type);
      if (!mounted.current) return;
      if (!frame.current) throw new Error('PRINT_NOT_READY');
      await frame.current.print(fresh);
    } catch (error) {
      if (!mounted.current) return;
      setBlocked(true);
      setFailure(/PRINT_/.test(String(error)) ? 'Chưa mở được hộp thoại in. Tải lại bản xem trước rồi thử lại trên trình duyệt.' : adminErrorMessage(error));
      if (/FORBIDDEN|NOT_AUTHENTICATED|ORDER_NOT_FOUND|permission denied/.test(String(error))) void refresh();
    } finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  return <View style={{ gap: 16 }}>
    <View style={adminStyles.row}>
      <AdminButton title={busy ? 'Đang chuẩn bị bản in…' : 'In / Lưu PDF'} primary disabled={busy || blocked || Platform.OS !== 'web'} onPress={() => { void print(); }} />
      {blocked && <AdminButton title="Tải lại bản xem trước" onPress={reload} />}
    </View>
    <Text style={adminStyles.description}>Trong hộp thoại in, chọn máy in hoặc “Lưu dưới dạng PDF”. Dùng khổ A4; tắt đầu trang/chân trang của trình duyệt nếu không muốn in kèm địa chỉ trang.</Text>
    {!!failure && <Text accessibilityRole="alert" style={{ color: '#B32642' }}>{failure}</Text>}
    {!blocked && <OrderDocumentFrame ref={frame} document={document} />}
  </View>;
}
