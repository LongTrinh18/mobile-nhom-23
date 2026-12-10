import { useCallback } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter, type Href } from 'expo-router';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { getAdminDashboard } from '../../../api/adminWorkspaceApi';
import { AdminButton, AdminHeading, AdminStatus, adminStyles } from '../../../components/admin/AdminUI';
import { Text } from '../../../components/ui/Text';
import { useAdmin } from '../../../features/admin/AdminContext';
import { useAdminQuery } from '../../../features/admin/useAdminQuery';
import { formatVnd } from '../../../types/shop';

export default function AdminDashboardScreen() {
  const { branchId, context } = useAdmin();
  const { width } = useWindowDimensions();
  const router = useRouter();
  const loader = useCallback(() => getAdminDashboard(branchId), [branchId]);
  const query = useAdminQuery(loader, 'dashboard');
  const data = query.data;
  const metrics = data ? [
    { title: 'Tổng số đơn hàng', value: String(data.order_count), icon: 'receipt-outline' as const, tone: '#1D63F0', tint: '#E9F0FF' },
    { title: 'Đơn chờ xác nhận', value: String(data.pending_count), icon: 'time-outline' as const, tone: '#B76615', tint: '#FFF3DF' },
    { title: 'Giá trị đơn hoàn tất', value: formatVnd(data.completed_value), icon: 'wallet-outline' as const, tone: '#168459', tint: '#E7F6EF' },
    { title: 'Số lượng khả dụng', value: String(data.available_units), icon: 'cube-outline' as const, tone: '#7047CB', tint: '#F0EBFF' },
  ] : [];
  return <View style={adminStyles.page}>
    <AdminHeading title="Tổng quan vận hành" description="Số liệu trong phạm vi được phân công · Toàn bộ thời gian">
      <AdminButton title="Làm mới" disabled={query.loading} onPress={query.retry} />
    </AdminHeading>
    <AdminStatus loading={query.loading} error={query.error} retry={query.retry} />
    {data && <>
      <View style={styles.metrics}>{metrics.map(metric => <View key={metric.title} style={styles.metric}>
        <View style={[styles.metricIcon, { backgroundColor: metric.tint }]}><Ionicons name={metric.icon} size={24} color={metric.tone} /></View>
        <Text style={adminStyles.description}>{metric.title}</Text><Text style={[styles.metricValue, width < 360 && styles.compactMetricValue]}>{metric.value}</Text>
      </View>)}</View>
      <View style={styles.overview}>
        <View style={[adminStyles.panel, styles.summary]}><Text style={adminStyles.panelTitle}>Một nhịp vận hành rõ ràng</Text>
          <Text style={styles.summaryText}>Theo dõi đơn mới, chuẩn bị hàng và kiểm tra tồn kho trong cùng không gian làm việc.</Text>
          <View style={styles.summaryLine}><Text style={[adminStyles.description, styles.summaryLabel]}>Chi nhánh trong phạm vi</Text><Text style={styles.summaryValue}>{data.branch_count}</Text></View>
          <View style={styles.summaryLine}><Text style={[adminStyles.description, styles.summaryLabel]}>Đơn đã hoàn tất</Text><Text style={styles.summaryValue}>{data.completed_count}</Text></View>
          <Text style={adminStyles.description}>Giá trị hoàn tất gồm các đơn đã nhận tại cửa hàng hoặc giao thành công, bao gồm phí giao hàng.</Text>
        </View>
        <View style={[adminStyles.panel, styles.summary]}><Text style={adminStyles.panelTitle}>Bắt đầu công việc</Text>
          <View style={styles.task}><Ionicons name="receipt-outline" size={24} color="#1D63F0" /><View style={{ flex: 1 }}>
            <Text style={styles.taskTitle}>Kiểm tra đơn hàng</Text><Text style={adminStyles.description}>{data.pending_count} đơn đang chờ xác nhận</Text>
          </View><AdminButton title="Mở đơn hàng" onPress={() => router.push('/admin/orders' as Href)} /></View>
          <View style={styles.task}><Ionicons name="cube-outline" size={24} color="#7047CB" /><View style={{ flex: 1 }}>
            <Text style={styles.taskTitle}>Theo dõi tồn kho</Text><Text style={adminStyles.description}>Thực có, đang giữ và số lượng có thể bán</Text>
          </View><AdminButton title="Xem tồn kho" onPress={() => router.push('/admin/inventory' as Href)} /></View>
          <View style={styles.roleNote}><Ionicons name="shield-checkmark-outline" size={19} color="#2858B7" />
            <Text style={styles.roleText}>{context?.role === 'admin' ? 'Bạn có quyền xem toàn hệ thống và lọc từng chi nhánh.' : 'Bạn đang xem dữ liệu của chi nhánh được phân công.'}</Text>
          </View>
        </View>
      </View>
    </>}
  </View>;
}
const styles = StyleSheet.create({
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 18 },
  metric: { backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: '#E3E9F3', padding: 22, gap: 16,
    flexGrow: 1, flexShrink: 1, flexBasis: 220, minWidth: 0 },
  metricIcon: { width: 46, height: 46, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  metricValue: { fontSize: 28, lineHeight: 38, fontWeight: '700', color: '#15233D' },
  compactMetricValue: { fontSize: 22, lineHeight: 32 },
  overview: { flexDirection: 'row', flexWrap: 'wrap', gap: 22 },
  summary: { flexGrow: 1, flexShrink: 1, flexBasis: 260, minWidth: 0, padding: 24, gap: 22 },
  summaryText: { fontSize: 16, lineHeight: 27, color: '#52627E' },
  summaryLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  summaryLabel: { flex: 1, minWidth: 0 },
  summaryValue: { fontSize: 22, fontWeight: '600', color: '#263A59' },
  task: { flexDirection: 'row', gap: 14, alignItems: 'center', flexWrap: 'wrap', paddingVertical: 12 },
  taskTitle: { fontSize: 16, fontWeight: '600', color: '#263A59', marginBottom: 5 },
  roleNote: { flexDirection: 'row', gap: 10, backgroundColor: '#F0F5FF', padding: 14, borderRadius: 10 },
  roleText: { flex: 1, fontSize: 14, lineHeight: 22, color: '#2858B7' },
});
