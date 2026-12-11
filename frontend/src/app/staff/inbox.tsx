import { useCallback, useEffect, useRef, useState } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { friendlyMessage } from '../../api/errors';
import { listSupportConversations, subscribeSupportInbox } from '../../api/supportApi';
import type { SupportConversation } from '../../api/types';
import { DestinationState } from '../../components/navigation/DestinationState';
import { TitleHeader } from '../../components/navigation/TitleHeader';
import { Chip } from '../../components/ui/primitives';
import { Text } from '../../components/ui/Text';
import { useAuth } from '../../context/AuthContext';
import { useCatalog } from '../../features/catalog/useCatalog';
import { relativeTime } from '../../services/notifications';
import { initials } from '../../services/profile';
import { inboxPreview } from '../../services/support';
import { theme } from '../../theme/theme';

type Tab = 'open' | 'closed';

/** Staff inbox: conversations this manager / admin is responsible for (filtered by RLS), live via Realtime. */
export default function StaffInboxScreen() {
  const router = useRouter();
  const { profile, initializing } = useAuth();
  const catalog = useCatalog();
  const isStaff = profile?.role === 'manager' || profile?.role === 'admin';
  const [tab, setTab] = useState<Tab>('open');
  const [state, setState] = useState<{ tab: Tab; list: SupportConversation[]; error: string | null } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [live, setLive] = useState(false);
  const tabRef = useRef<Tab>('open');

  const load = useCallback(async (which: Tab) => {
    try { const list = await listSupportConversations(which); setState({ tab: which, list, error: null }); }
    catch (e) { setState({ tab: which, list: [], error: friendlyMessage(e) }); }
    finally { setRefreshing(false); }
  }, []);

  useFocusEffect(useCallback(() => { if (isStaff) void load(tab); }, [isStaff, tab, load]));
  useEffect(() => { tabRef.current = tab; }, [tab]);
  // Realtime: any change in the inbox reloads the visible tab
  useEffect(() => {
    if (!isStaff) return;
    return subscribeSupportInbox(() => { void load(tabRef.current); }, status => setLive(status === 'SUBSCRIBED'));
  }, [isStaff, load]);

  const header = <Stack.Screen options={{ header: () => <TitleHeader title="Hộp thư khách hàng"
    subtitle={live ? 'Đang cập nhật trực tiếp' : 'Kéo xuống để tải lại'} online={live} /> }} />;
  if (initializing) return <View style={[styles.page, styles.center]}>{header}<ActivityIndicator color={theme.colors.primary} /></View>;
  if (!isStaff) return <View style={styles.page}>{header}
    <DestinationState icon="lock-closed-outline" title="Chỉ dành cho nhân viên" description="Đăng nhập bằng tài khoản quản lý cửa hàng hoặc quản trị viên." /></View>;

  const current = state?.tab === tab ? state : null;
  const branchName = (id: string | null) => id ? catalog.data?.branches.find(b => b.id === id)?.name ?? 'Chi nhánh' : 'Hỏi chung';
  const unread = (current?.list ?? []).reduce((sum, c) => sum + c.staff_unread, 0);

  return <View style={styles.page}>{header}
    <View style={styles.tabs}>
      <Chip label={'Đang mở' + (tab === 'open' && unread ? ` · ${unread} mới` : '')} selected={tab === 'open'} onPress={() => setTab('open')} />
      <Chip label="Đã kết thúc" selected={tab === 'closed'} onPress={() => setTab('closed')} />
    </View>
    <ScrollView contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load(tab); }}
        tintColor={theme.colors.primary} colors={[theme.colors.primary]} />}>
      {!current ? <ActivityIndicator color={theme.colors.primary} style={{ marginTop: 40 }} />
        : current.error ? <DestinationState icon="cloud-offline-outline" title="Chưa tải được hộp thư" description={current.error}
          actionLabel="Thử lại" onAction={() => { void load(tab); }} />
        : !current.list.length ? <DestinationState icon="chatbubbles-outline" title={tab === 'open' ? 'Chưa có tin nhắn mới' : 'Chưa có cuộc trò chuyện đã kết thúc'}
          description="Khi khách nhắn cho cửa hàng, cuộc trò chuyện sẽ hiện ở đây." />
        : <View style={styles.list}>{current.list.map(conv => {
          const waiting = conv.staff_unread > 0;
          return <Pressable key={conv.id} accessibilityRole="button"
            accessibilityLabel={`${conv.customer_name}, ${waiting ? conv.staff_unread + ' tin chưa đọc, ' : ''}${conv.last_message_preview ?? ''}`}
            onPress={() => router.push({ pathname: '/staff/chat/[id]', params: { id: conv.id } } as any)}
            style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.colors.soft }]}>
            <View style={styles.avatar}><Text style={styles.avatarText}>{initials(conv.customer_name)}</Text></View>
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <View style={styles.rowHead}>
                <Text style={[styles.name, waiting && styles.bold]} numberOfLines={1}>{conv.customer_name}</Text>
                <Text style={[styles.time, waiting && { color: theme.colors.primary }]}>{relativeTime(conv.last_message_at)}</Text>
              </View>
              <Text style={[styles.preview, waiting && styles.previewUnread]} numberOfLines={1}>
                {inboxPreview(conv.last_message_preview, conv.last_sender_role, 'staff')}
              </Text>
              <View style={styles.tags}>
                <View style={styles.tag}><Ionicons name="storefront-outline" size={11} color={theme.colors.muted} />
                  <Text style={styles.tagText}>{branchName(conv.branch_id)}</Text></View>
                {!!conv.order_id && <View style={styles.tag}><Ionicons name="receipt-outline" size={11} color={theme.colors.muted} />
                  <Text style={styles.tagText}>Về đơn hàng</Text></View>}
                {conv.status === 'open' && conv.handled_by === 'ai' ? <View style={[styles.tag, styles.tagAi]}>
                  <Ionicons name="sparkles" size={10} color={theme.colors.info} />
                  <Text style={[styles.tagText, { color: theme.colors.info }]}>AI đang trả lời</Text></View>
                  : conv.status === 'open' && conv.last_sender_role !== 'staff' && <View style={[styles.tag, styles.tagWait]}>
                  <Text style={[styles.tagText, { color: theme.colors.warning }]}>Chờ trả lời</Text></View>}
              </View>
            </View>
            {waiting && <View style={styles.badge}><Text style={styles.badgeText}>{conv.staff_unread > 99 ? '99+' : conv.staff_unread}</Text></View>}
          </Pressable>;
        })}</View>}
    </ScrollView>
  </View>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: theme.colors.background },
  center: { alignItems: 'center', justifyContent: 'center' },
  tabs: { flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingVertical: 10, backgroundColor: theme.colors.surface },
  content: { paddingBottom: 32 },
  list: { backgroundColor: theme.colors.surface },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.colors.border },
  avatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: theme.colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: theme.colors.primary, fontSize: 18, fontWeight: '800' },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flex: 1, fontSize: 15, color: theme.colors.ink, fontWeight: '600' },
  bold: { fontWeight: '800' },
  time: { fontSize: 11, color: theme.colors.muted },
  preview: { fontSize: 13, color: theme.colors.muted },
  previewUnread: { color: theme.colors.ink, fontWeight: '600' },
  tags: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, backgroundColor: theme.colors.soft },
  tagWait: { backgroundColor: theme.colors.warningSoft },
  tagAi: { backgroundColor: theme.colors.infoSoft },
  tagText: { fontSize: 10, color: theme.colors.muted, fontWeight: '600' },
  badge: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: theme.colors.primary, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: '#fff', fontSize: 11, fontWeight: '800' },
});
