import { useCallback, useState } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useRouter } from 'expo-router';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../../components/ui/Text';
import type { AppNotification } from '../../api/types';
import { DestinationState } from '../../components/navigation/DestinationState';
import { useTabBarInset } from '../../components/navigation/AppTabBar';
import { Notice } from '../../components/ui/primitives';
import { useAuth } from '../../context/AuthContext';
import { useNotifications } from '../../context/NotificationsContext';
import { hasSupabaseConfig } from '../../lib/supabase';
import { loginTarget } from '../../navigation/routes';
import { notificationLook, relativeTime } from '../../services/notifications';
import { theme } from '../../theme/theme';

const toneColor = {
  info: [theme.colors.info, theme.colors.infoSoft], success: [theme.colors.success, theme.colors.successSoft],
  danger: [theme.colors.danger, theme.colors.dangerSoft], warning: [theme.colors.warning, theme.colors.warningSoft],
  neutral: [theme.colors.muted, theme.colors.soft],
} as const;

function NotificationRow({ item, onPress }: { item: AppNotification; onPress: () => void }) {
  const look = item.kind === 'support_message' ? { icon: 'chatbubble-ellipses-outline' as const, tone: 'info' as const } : notificationLook(item.status);
  const [color, background] = toneColor[look.tone];
  const unread = !item.read_at;
  return <Pressable accessibilityRole="button" accessibilityLabel={(unread ? 'Chưa đọc. ' : '') + item.title + '. ' + item.body}
    accessibilityHint={item.kind === 'support_message' ? 'Mở cuộc trò chuyện với cửa hàng' : 'Mở mục Đơn hàng'} onPress={onPress}
    style={({ pressed }) => [styles.row, unread && styles.rowUnread, pressed && { opacity: 0.85 }]}>
    <View style={[styles.icon, { backgroundColor: background }]}><Ionicons name={look.icon} size={20} color={color} /></View>
    <View style={styles.rowText}>
      <View style={styles.rowHead}>
        <Text style={[styles.rowTitle, unread && styles.rowTitleUnread]} numberOfLines={1}>{item.title}</Text>
        {unread && <View style={styles.dot} />}
      </View>
      <Text style={styles.rowBody}>{item.body}</Text>
      <Text style={styles.rowTime}>{relativeTime(item.created_at)}</Text>
    </View>
  </Pressable>;
}

export default function NotificationsScreen() {
  const router = useRouter();
  const { user, initializing } = useAuth();
  const { items, unreadCount, loading, error, refresh, markRead, markAllRead } = useNotifications();
  const [refreshing, setRefreshing] = useState(false);
  const tabInset = useTabBarInset();
  // Opening the tab re-checks the server, in case Realtime missed something while the app was in the background.
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));
  const reload = async () => { setRefreshing(true); try { await refresh(); } finally { setRefreshing(false); } };
  const open = (item: AppNotification) => {
    if (!item.read_at) void markRead([item.id]);
    if (item.kind === 'support_message') router.push('/chatbot');
    else if (item.order_id) router.navigate('/orders');
  };

  const signedIn = Boolean(user);
  return <ScrollView style={styles.page} contentContainerStyle={[styles.content, { paddingBottom: 32 + tabInset }]}
    refreshControl={signedIn ? <RefreshControl refreshing={refreshing} onRefresh={() => { void reload(); }}
      tintColor={theme.colors.primary} colors={[theme.colors.primary]} /> : undefined}>
    <View style={styles.header}>
      <View style={{ flex: 1 }}>
        <Text accessibilityRole="header" style={styles.title}>Thông báo</Text>
        {signedIn && items.length > 0 && <Text style={styles.subtitle}>{unreadCount ? unreadCount + ' chưa đọc' : 'Đã đọc hết'}</Text>}
      </View>
      {unreadCount > 0 && <Pressable accessibilityRole="button" onPress={() => { void markAllRead(); }} hitSlop={8}>
        <Text style={styles.link}>Đánh dấu đã đọc</Text>
      </Pressable>}
    </View>

    {!hasSupabaseConfig ? <DestinationState icon="notifications-outline" title="Chưa có thông báo"
        description="Chế độ demo: thông báo trạng thái đơn hàng cần kết nối Supabase."
        actionLabel="Xem đơn hàng" onAction={() => router.navigate('/orders')} />
      : initializing || loading ? <ActivityIndicator accessibilityLabel="Đang tải thông báo" color={theme.colors.primary} style={{ marginTop: 40 }} />
      : !signedIn ? <DestinationState icon="notifications-outline" title="Nhận thông báo đơn hàng"
        description="Đăng nhập để biết khi đơn được xác nhận, sẵn sàng nhận hoặc đang giao."
        actionLabel="Đăng nhập" onAction={() => router.push(loginTarget({ pathname: '/notifications' }) as never)} />
      : error && !items.length ? <DestinationState icon="cloud-offline-outline" title="Chưa tải được thông báo" description={error}
        actionLabel="Thử lại" onAction={() => { void refresh(); }} />
      : !items.length ? <DestinationState icon="notifications-outline" title="Chưa có thông báo"
        description="Khi đơn hàng được xác nhận, sẵn sàng nhận hoặc đang giao, bạn sẽ thấy thông báo tại đây."
        actionLabel="Xem đơn hàng" onAction={() => router.navigate('/orders')} />
      : <>
        {!!error && <View style={{ marginHorizontal: 16 }}><Notice tone="warning">{error}</Notice></View>}
        <View style={styles.list}>{items.map(item => <NotificationRow key={item.id} item={item} onPress={() => open(item)} />)}</View>
      </>}
  </ScrollView>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: theme.colors.background }, content: { paddingTop: 16, paddingBottom: 32, gap: 12 },
  header: { flexDirection: 'row', alignItems: 'flex-end', gap: 12, marginHorizontal: 16 },
  title: { fontSize: 24, fontWeight: '800', color: theme.colors.ink },
  subtitle: { fontSize: 13, color: theme.colors.muted, marginTop: 2 },
  link: { color: theme.colors.primary, fontWeight: '700', fontSize: 13, paddingBottom: 2 },
  list: { backgroundColor: theme.colors.surface, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: theme.colors.border },
  row: { flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.colors.border },
  rowUnread: { backgroundColor: theme.colors.primarySoft },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  rowText: { flex: 1, gap: 3 },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowTitle: { flex: 1, fontSize: 14, fontWeight: '600', color: theme.colors.ink },
  rowTitleUnread: { fontWeight: '700' },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: theme.colors.primary },
  rowBody: { fontSize: 13, lineHeight: 18, color: theme.colors.text },
  rowTime: { fontSize: 12, color: theme.colors.muted },
});
