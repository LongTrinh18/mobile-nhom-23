import { useCallback, useState } from 'react';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { getAdminOrder } from '../../../../api/adminWorkspaceApi';
import { AdminButton, AdminHeading, AdminStatus, OrderBadge, adminStyles, orderLabels } from '../../../../components/admin/AdminUI';
import { AdminOrderActions } from '../../../../components/admin/AdminOrderActions';
import { Text } from '../../../../components/ui/Text';
import { useAdmin } from '../../../../features/admin/AdminContext';
import { useAdminQuery } from '../../../../features/admin/useAdminQuery';
import { firstParam } from '../../../../navigation/routes';
import { fulfillmentLabels, orderDate } from '../../../../services/admin-orders';
import type { AdminOrderTransition } from '../../../../types/admin';
import { formatVnd } from '../../../../types/shop';

const actorRoles = { admin: 'Admin', manager: 'Nhân viên', customer: 'Khách hàng', system: 'Hệ thống' };
export default function AdminOrderDetailScreen() {
  const params = useLocalSearchParams(), id = firstParam(params.id);
  const router = useRouter();
  const { scopeKey } = useAdmin();
  const loader = useCallback(() => getAdminOrder(id), [id]);
  const query = useAdminQuery(loader, 'order:' + id);
  const order = query.data;
  const [notice, setNotice] = useState<{ scope: string; id: string; text: string } | null>(null);
  function changed(result: AdminOrderTransition) {
    setNotice({ scope: scopeKey, id, text: result.repeated ? 'Thao tác đã được ghi nhận trước đó. Đã tải lại trạng thái hiện tại.' : 'Đã cập nhật trạng thái đơn hàng.' });
    query.retry();
  }
  return <View style={[adminStyles.page, { gap: 20 }]}>
    <AdminHeading title={order ? 'Đơn ' + order.order_code : 'Chi tiết đơn hàng'} description={order ? 'Tạo lúc ' + orderDate(order.created_at) + ' (UTC+7)' : 'Thông tin theo quyền của tài khoản.'}>
      <AdminButton title="Danh sách đơn" onPress={() => router.replace('/admin/orders' as Href)} />
      <AdminButton title="Phiếu bán / Biên nhận" disabled={!order} onPress={() => router.push(('/admin/orders/' + id + '/print') as Href)} />
      <AdminButton title="Làm mới" disabled={query.loading} onPress={query.retry} />
    </AdminHeading>
    {notice?.scope === scopeKey && notice.id === id && <Text accessibilityLiveRegion="polite" style={styles.success}>{notice.text}</Text>}
    <AdminStatus loading={query.loading} error={query.error} retry={query.retry} />
    {order && <>
      <View style={adminStyles.row}><OrderBadge status={order.status} />
        <Text style={styles.fulfillment}>{fulfillmentLabels[order.fulfillment_type]}</Text><Text style={adminStyles.cellText}>{order.branch_name}</Text></View>
      <View style={styles.columns}>
        <View style={styles.main}>
          <View style={[adminStyles.panel, styles.panel]}>
            <Text style={adminStyles.panelTitle}>Sản phẩm trong đơn</Text>
            {order.items.map(item => <View key={item.id} style={styles.line}>
              <View style={{ flex: 1, minWidth: 120, gap: 4 }}><Text style={styles.name}>{item.product_name}</Text>
                <Text style={adminStyles.description}>{item.sku + ' · ' + item.color + ' · ' + item.size}</Text>
                <Text style={adminStyles.description}>{item.quantity + ' × ' + formatVnd(item.unit_price)}</Text></View>
              <Text style={styles.name}>{formatVnd(item.quantity * item.unit_price)}</Text>
            </View>)}
            {[['Tiền hàng', order.subtotal_amount], ['Giảm giá', order.discount_amount], ['Phí giao hàng', order.shipping_fee]].map(([label, amount]) =>
              <View key={String(label)} style={styles.totalLine}><Text style={adminStyles.description}>{label}</Text><Text style={styles.name}>{formatVnd(Number(amount))}</Text></View>)}
            <View style={styles.totalLine}><Text style={adminStyles.panelTitle}>Tổng cộng</Text><Text style={styles.total}>{formatVnd(order.total_amount)}</Text></View>
            <Text style={adminStyles.description}>{'Thanh toán khi nhận hàng (COD) · ' + (order.payment_status === 'paid' ? 'Đã thanh toán' : 'Chưa thanh toán')}</Text>
          </View>
          <View style={[adminStyles.panel, styles.panel]}>
            <Text style={adminStyles.panelTitle}>{order.fulfillment_type === 'pickup' ? 'Nhận tại cửa hàng' : 'Thông tin giao hàng'}</Text>
            <Text style={styles.name}>{order.customer_name}</Text><Text style={adminStyles.cellText}>{order.customer_phone}</Text>
            {order.fulfillment_type === 'pickup' ? <>
              <Text style={adminStyles.cellText}>{order.branch_name}</Text><Text style={adminStyles.description}>{order.branch_address}</Text>
              {!!order.branch_phone && <Text style={adminStyles.description}>{'Điện thoại cửa hàng: ' + order.branch_phone}</Text>}
              {!!order.pickup_deadline && <Text style={styles.deadline}>{'Hạn nhận: ' + orderDate(order.pickup_deadline) + ' (UTC+7)'}</Text>}
            </> : <>
              <Text style={adminStyles.cellText}>{order.delivery_address}</Text>
              {!!order.shipped_at && <Text style={adminStyles.description}>{'Bắt đầu giao: ' + orderDate(order.shipped_at)}</Text>}
            </>}
            {!!order.completed_at && <Text style={adminStyles.description}>{'Hoàn tất: ' + orderDate(order.completed_at)}</Text>}
            {!!order.note && <Text style={adminStyles.cellText}>{'Ghi chú: ' + order.note}</Text>}
          </View>
        </View>
        <View style={styles.aside}>
          <AdminOrderActions key={order.id + ':' + order.status} order={order} onChanged={changed} onReload={query.retry} />
          <View style={[adminStyles.panel, styles.panel]}>
            <Text style={adminStyles.panelTitle}>Lịch sử xử lý</Text>
            <Text style={adminStyles.description}>Giờ Việt Nam (UTC+7)</Text>
            {order.history.map(event => <View key={event.id} style={styles.historyRow}>
              <View style={styles.dot} /><View style={{ flex: 1, minWidth: 0, gap: 5 }}>
                <Text style={styles.name}>{event.source === 'baseline' ? 'Trạng thái khi bắt đầu ghi lịch sử' : event.source === 'created' ? 'Đã tạo đơn' :
                  (event.from_status ? orderLabels[event.from_status] + ' → ' : '') + orderLabels[event.to_status]}</Text>
                {(event.source === 'baseline' || event.source === 'created') && <OrderBadge status={event.to_status} />}
                <Text style={adminStyles.description}>{event.actor_name + ' · ' + actorRoles[event.actor_role]}</Text>
                <Text style={adminStyles.description}>{orderDate(event.created_at)}</Text>
                {!!event.reason && <Text style={adminStyles.cellText}>{event.reason}</Text>}
              </View>
            </View>)}
          </View>
        </View>
      </View>
    </>}
  </View>;
}
const styles = StyleSheet.create({
  columns: { flexDirection: 'row', flexWrap: 'wrap', gap: 20, alignItems: 'flex-start' },
  main: { flexGrow: 2, flexShrink: 1, flexBasis: 240, minWidth: 0, gap: 20 },
  aside: { flexGrow: 1, flexShrink: 1, flexBasis: 240, minWidth: 0, gap: 20 },
  panel: { padding: 20, gap: 16 }, line: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 14,
    paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#EDF1F7' },
  name: { fontSize: 16, fontWeight: '600', lineHeight: 24, color: '#263A59' },
  totalLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 },
  total: { fontSize: 24, lineHeight: 32, color: '#1D63F0', fontWeight: '700' },
  success: { fontSize: 15, lineHeight: 23, color: '#176644' }, fulfillment: { fontSize: 15, color: '#2858B7', fontWeight: '600' },
  deadline: { fontSize: 15, lineHeight: 23, color: '#9D6511' }, historyRow: { flexDirection: 'row', gap: 12,
    paddingVertical: 12, borderTopWidth: 1, borderTopColor: '#EDF1F7' }, dot: { width: 9, height: 9, borderRadius: 5, marginTop: 7, backgroundColor: '#1D63F0' },
});
