import type { PropsWithChildren } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../ui/Text';
import { theme } from '../../theme/theme';

export const orderLabels: Record<string, string> = {
  pending: 'Chờ xác nhận', confirmed: 'Đã xác nhận', ready_for_pickup: 'Sẵn sàng nhận',
  completed: 'Đã nhận hàng', shipping: 'Đang giao', delivered: 'Đã giao hàng',
  delivery_failed: 'Giao thất bại', cancelled: 'Đã hủy', expired: 'Hết hạn',
};
export function AdminHeading({ title, description, children }: PropsWithChildren<{ title: string; description: string }>) {
  return <View style={adminStyles.heading}><View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 220, minWidth: 0 }}>
    <Text accessibilityRole="header" style={adminStyles.title}>{title}</Text>
    <Text style={adminStyles.description}>{description}</Text>
  </View>{children}</View>;
}
export function AdminButton({ title, onPress, disabled = false, primary = false }: {
  title: string; onPress: () => void; disabled?: boolean; primary?: boolean;
}) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
    style={({ pressed }) => [adminStyles.button, primary && adminStyles.primaryButton,
      (disabled || pressed) && { opacity: disabled ? 0.45 : 0.8 }]}>
    <Text style={[adminStyles.buttonText, primary && { color: '#fff' }]}>{title}</Text>
  </Pressable>;
}
export function AdminStatus({ loading, error, retry, empty }: { loading?: boolean; error?: string | null; retry?: () => void; empty?: string }) {
  if (loading) return <View style={adminStyles.message}><ActivityIndicator color={theme.colors.primary} />
    <Text style={adminStyles.description}>Đang tải dữ liệu…</Text></View>;
  if (error) return <View accessibilityRole="alert" style={adminStyles.message}>
    <Text style={adminStyles.description}>{error}</Text>{retry && <AdminButton title="Thử lại" onPress={retry} />}</View>;
  return empty ? <View style={adminStyles.message}><Text style={adminStyles.description}>{empty}</Text></View> : null;
}
export function OrderBadge({ status }: { status: string }) {
  const success = ['completed', 'delivered'].includes(status);
  const negative = ['cancelled', 'expired', 'delivery_failed'].includes(status);
  return <View style={[adminStyles.badge, { backgroundColor: success ? '#E5F7EE' : negative ? '#FFF0F2' : '#EDF2FF' }]}>
    <Text style={{ fontSize: 14, color: success ? '#176644' : negative ? '#B32642' : '#2858B7', fontWeight: '600' }}>
      {orderLabels[status] ?? status}
    </Text>
  </View>;
}
export function AdminPager({ offset, total, count, loading, onChange }: {
  offset: number; total: number; count: number; loading: boolean; onChange: (value: number) => void;
}) {
  return <View style={adminStyles.pager}>
    <Text style={adminStyles.description}>{total ? offset + 1 : 0}–{Math.min(offset + count, total)} / {total} kết quả</Text>
    <View style={adminStyles.row}>
      <AdminButton title="Trang trước" disabled={loading || offset === 0} onPress={() => onChange(Math.max(0, offset - 25))} />
      <AdminButton title="Trang sau" disabled={loading || offset + 25 >= total} onPress={() => onChange(offset + 25)} />
    </View>
  </View>;
}
export const adminStyles = StyleSheet.create({
  page: { width: '100%', maxWidth: 1480, alignSelf: 'center', padding: 28, gap: 24 },
  heading: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 16 },
  title: { fontSize: 30, fontWeight: '700', color: '#15233D', lineHeight: 40 },
  description: { fontSize: 14, lineHeight: 22, color: '#63718A' },
  panel: { backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: '#E3E9F3', overflow: 'hidden' },
  panelTitle: { fontSize: 18, lineHeight: 26, fontWeight: '700', color: '#15233D' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap', maxWidth: '100%' },
  button: { minHeight: 44, maxWidth: '100%', paddingHorizontal: 18, paddingVertical: 11, borderRadius: 10,
    borderWidth: 1, borderColor: '#DCE3EF', backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  primaryButton: { backgroundColor: theme.colors.primary, borderColor: theme.colors.primary },
  buttonText: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: '#263A59' },
  message: { minHeight: 180, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 28 },
  badge: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 7 },
  tableHeader: { flexDirection: 'row', backgroundColor: '#F7F9FD', borderBottomWidth: 1, borderBottomColor: '#E3E9F3', minHeight: 50, alignItems: 'center' },
  tableRow: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: '#EDF1F7', minHeight: 72, alignItems: 'center' },
  cell: { paddingHorizontal: 16, paddingVertical: 14 },
  cellText: { fontSize: 14, lineHeight: 21, color: '#263A59' },
  headerText: { fontSize: 14, fontWeight: '600', color: '#63718A' },
  search: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#DCE3EF', borderRadius: 10,
    minHeight: 46, minWidth: 240, flex: 1, paddingHorizontal: 16, fontSize: 16, color: '#263A59' },
  pager: { padding: 18, gap: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' },
});
