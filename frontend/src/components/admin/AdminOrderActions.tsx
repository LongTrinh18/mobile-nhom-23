import { useEffect, useRef, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { transitionAdminOrder, adminErrorMessage } from '../../api/adminWorkspaceApi';
import { useAdmin } from '../../features/admin/AdminContext';
import { confirmAction } from '../../lib/feedback';
import { createOrderIntent, orderActionLabels, orderFailureKind, reasonRequired } from '../../services/admin-orders';
import type { AdminOrderDetail, AdminOrderIntent, AdminOrderTransition } from '../../types/admin';
import { Text } from '../ui/Text';
import { Input } from '../shop/Input';
import { AdminSelect } from './AdminSelect';
import { AdminButton, adminStyles, orderLabels } from './AdminUI';

export function AdminOrderActions({ order, onChanged, onReload }: {
  order: AdminOrderDetail; onChanged: (result: AdminOrderTransition) => void; onReload: () => void;
}) {
  const { refresh } = useAdmin();
  const [target, setTarget] = useState(order.allowed_transitions[0] ?? '');
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState<AdminOrderIntent | null>(null);
  const [busy, setBusy] = useState(false), [failure, setFailure] = useState('');
  const [kind, setKind] = useState<'reload' | 'permission' | 'retry'>('retry');
  const lock = useRef(false), mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  async function send(intent: AdminOrderIntent) {
    if (!mounted.current) return;
    setBusy(true); setFailure('');
    try {
      const result = await transitionAdminOrder(intent);
      if (mounted.current) { setPending(null); onChanged(result); }
    } catch (error) {
      if (!mounted.current) return;
      const next = orderFailureKind(error);
      setKind(next); setFailure(adminErrorMessage(error));
      if (next === 'permission') void refresh();
    }
  }
  async function submit() {
    if (lock.current || pending) return;
    lock.current = true; setFailure('');
    try {
      if (!target || !order.allowed_transitions.includes(target)) throw new Error('Chọn thao tác được phép cho đơn này.');
      const intent = createOrderIntent(order.id, order.status, target, reasonRequired(target) ? reason : '');
      const receipt = target === 'completed' || target === 'delivered'
        ? '\nXác nhận khách đã nhận hàng và thanh toán khi nhận hàng (COD).' : '';
      if (!await confirmAction(orderActionLabels[target] ?? 'Cập nhật đơn',
        order.order_code + ': ' + orderLabels[order.status] + ' → ' + orderLabels[target] + '.' + receipt +
        (intent.reason ? '\nLý do: ' + intent.reason : ''), 'Xác nhận')) return;
      if (!mounted.current) return;
      setPending(intent);
      await send(intent);
    } catch (error) { if (mounted.current) setFailure(error instanceof Error ? error.message : 'Kiểm tra lại thao tác.'); }
    finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  async function retry() {
    if (!pending || lock.current) return;
    lock.current = true;
    try { await send(pending); } finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  return <View style={[adminStyles.panel, styles.panel]}>
    <Text style={adminStyles.panelTitle}>Xử lý đơn hàng</Text>
    {!order.allowed_transitions.length ? <Text style={adminStyles.description}>Đơn đã kết thúc xử lý. Lịch sử được giữ nguyên.</Text> : <>
      <AdminSelect label="Thao tác tiếp theo" value={target} disabled={busy || Boolean(pending)}
        options={order.allowed_transitions.map(value => ({ value, label: orderActionLabels[value] ?? orderLabels[value] }))}
        onChange={value => { setTarget((value || order.allowed_transitions[0]) as typeof target); setFailure(''); }} />
      {reasonRequired(target) && <Input label="Lý do xử lý" value={reason} onChangeText={setReason} maxLength={1000}
        multiline editable={!busy && !pending} hint="Bắt buộc từ 3 đến 1000 ký tự; được lưu trong lịch sử đơn." />}
      {!!failure && <View accessibilityRole="alert" style={styles.error}><Text style={styles.errorText}>{failure}</Text></View>}
      {pending && !busy && kind === 'retry' && <Text style={adminStyles.description}>Chưa xác định được kết quả. Thử lại cùng thao tác để kiểm tra, hệ thống tránh xử lý trùng.</Text>}
      {!pending ? <AdminButton title={busy ? 'Đang cập nhật…' : orderActionLabels[target] ?? 'Cập nhật trạng thái'} primary disabled={busy} onPress={() => { void submit(); }} />
        : <View style={{ gap: 10 }}>
          {kind === 'retry' && <AdminButton title={busy ? 'Đang cập nhật…' : 'Thử lại thao tác'} primary disabled={busy} onPress={() => { void retry(); }} />}
          <AdminButton title="Tải trạng thái mới" disabled={busy} onPress={onReload} />
        </View>}
      <Text style={adminStyles.description}>Chỉ hiển thị thao tác hợp lệ với trạng thái và cách nhận hiện tại. Mọi thay đổi đều được kiểm tra quyền và lưu lịch sử.</Text>
    </>}
  </View>;
}
const styles = StyleSheet.create({
  panel: { padding: 20, gap: 16 }, error: { padding: 12, borderRadius: 9, backgroundColor: '#FFF0F2' },
  errorText: { fontSize: 14, lineHeight: 22, color: '#B32642' },
});
