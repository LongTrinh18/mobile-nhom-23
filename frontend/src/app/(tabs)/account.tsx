import { useCallback, useState, type ComponentProps, type ReactNode } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useRouter } from 'expo-router';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { getOrders } from '../../api/orderApi';
import { listSupportConversations } from '../../api/supportApi';
import { getMyReviewableItems } from '../../api/reviewApi';
import type { OrderStatus } from '../../api/types';
import { Button } from '../../components/shop/Button';
import { useTabBarInset } from '../../components/navigation/AppTabBar';
import { Notice } from '../../components/ui/primitives';
import { Text } from '../../components/ui/Text';
import { useAuth } from '../../context/AuthContext';
import { useCart } from '../../context/CartContext';
import { useNotifications } from '../../context/NotificationsContext';
import { confirmAction, notify } from '../../lib/feedback';
import { hasSupabaseConfig } from '../../lib/supabase';
import { authErrorMessage } from '../../services/auth-service';
import { initials, missingProfileFields, orderShortcuts, type OrderShortcut } from '../../services/profile';
import { theme } from '../../theme/theme';

type IconName = ComponentProps<typeof Ionicons>['name'];
const shortcutIcon: Record<OrderShortcut['key'], IconName> = {
  pending: 'wallet-outline', preparing: 'cube-outline', receiving: 'bicycle-outline', done: 'star-outline',
};
const roleLabel = { admin: 'Quản trị viên', manager: 'Quản lý cửa hàng', customer: 'Thành viên' } as const;

function MenuItem({ icon, label, detail, badge, onPress, last }: {
  icon: IconName; label: string; detail?: string; badge?: number; onPress: () => void; last?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label + (badge ? ', ' + badge + ' mới' : '')} onPress={onPress}
    style={({ pressed }) => [styles.menuItem, !last && styles.menuDivider, pressed && { backgroundColor: theme.colors.soft }]}>
    <Ionicons name={icon} size={21} color={theme.colors.text} />
    <Text style={styles.menuLabel}>{label}</Text>
    {!!badge && <View style={styles.menuBadge}><Text style={styles.menuBadgeText}>{badge > 99 ? '99+' : badge}</Text></View>}
    {!!detail && <Text style={styles.menuDetail} numberOfLines={1}>{detail}</Text>}
    <Ionicons name="chevron-forward" size={17} color={theme.colors.subtle} />
  </Pressable>;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <View style={styles.section}>
    <Text style={styles.sectionTitle}>{title}</Text>
    <View style={styles.sectionCard}>{children}</View>
  </View>;
}

function Measure({ label, value, onPress }: { label: string; value: string | null; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label + ': ' + (value ?? 'chưa cập nhật')} onPress={onPress} style={styles.measure}>
    <Text style={[styles.measureValue, !value && styles.measureEmpty]}>{value ?? '—'}</Text>
    <Text style={styles.measureLabel}>{label}</Text>
  </Pressable>;
}

export default function AccountScreen() {
  const router = useRouter();
  const { user, profile, initializing, profileLoading, error, refreshProfile, signOut } = useAuth();
  const { count } = useCart();
  const { unreadCount } = useNotifications();
  const [signingOut, setSigningOut] = useState(false);
  const tabInset = useTabBarInset();
  const [statuses, setStatuses] = useState<{ owner: string; list: OrderStatus[] } | null>(null);
  const [staffInbox, setStaffInbox] = useState<{ owner: string; waiting: number } | null>(null);
  const [toReview, setToReview] = useState<{ owner: string; count: number } | null>(null);
  const isStaff = profile?.role === 'manager' || profile?.role === 'admin';

  // Order counts for the shortcut row, refreshed whenever the tab is opened.
  useFocusEffect(useCallback(() => {
    const owner = user?.id;
    if (!owner || !hasSupabaseConfig) return;
    let active = true;
    getOrders().then(orders => { if (active) setStatuses({ owner, list: orders.filter(o => o.user_id === owner).map(o => o.status) }); })
      .catch(() => { /* counts are optional */ });
    getMyReviewableItems().then(items => { if (active) setToReview({ owner, count: items.filter(i => !i.review_id).length }); })
      .catch(() => { /* optional (migration 12) */ });
    // staff: unread customer messages for the inbox entry
    if (isStaff) listSupportConversations('open').then(list => {
      if (active) setStaffInbox({ owner, waiting: list.reduce((sum, c) => sum + c.staff_unread, 0) });
    }).catch(() => { /* optional */ });
    return () => { active = false; };
  }, [user?.id, isStaff]));

  async function logout() {
    if (signingOut || !(await confirmAction('Đăng xuất', 'Bạn muốn đăng xuất khỏi thiết bị này?', 'Đăng xuất'))) return;
    setSigningOut(true);
    try { await signOut(); }
    catch (e) { notify('Không thể đăng xuất', authErrorMessage(e)); }
    finally { setSigningOut(false); }
  }

  if (initializing) return <View style={[styles.screen, styles.center]}>
    <ActivityIndicator color={theme.colors.primary} /><Text style={styles.muted}>Đang khôi phục phiên đăng nhập…</Text>
  </View>;

  if (!user) return <ScrollView style={styles.screen} contentContainerStyle={[styles.page, { paddingBottom: 32 + tabInset }]}>
    <View style={styles.hero}>
      <View style={[styles.avatar, styles.guestAvatar]}><Ionicons name="person" size={34} color={theme.colors.primary} /></View>
      <Text style={styles.heroName}>Chào bạn!</Text>
      <Text style={styles.heroSub}>Đăng nhập để lưu giỏ hàng, đặt hàng và theo dõi đơn của bạn.</Text>
      <View style={styles.guestActions}>
        <Pressable accessibilityRole="button" disabled={!hasSupabaseConfig} onPress={() => router.push('/auth/login')}
          style={({ pressed }) => [styles.heroButton, styles.heroButtonSolid, pressed && { opacity: 0.85 }, !hasSupabaseConfig && { opacity: 0.5 }]}>
          <Text style={styles.heroButtonSolidText}>Đăng nhập</Text>
        </Pressable>
        <Pressable accessibilityRole="button" disabled={!hasSupabaseConfig} onPress={() => router.push('/auth/register')}
          style={({ pressed }) => [styles.heroButton, pressed && { opacity: 0.85 }, !hasSupabaseConfig && { opacity: 0.5 }]}>
          <Text style={styles.heroButtonText}>Đăng ký</Text>
        </Pressable>
      </View>
    </View>
    <View style={styles.body}>
      {!hasSupabaseConfig && <Notice tone="warning">Chế độ demo: chưa kết nối Supabase nên chưa thể đăng nhập.</Notice>}
      {!!error && <Notice tone="danger">{error}</Notice>}
      <Section title="Mua sắm">
        <MenuItem icon="shirt-outline" label="Xem sản phẩm" onPress={() => router.push('/products')} />
        <MenuItem icon="bag-handle-outline" label="Giỏ hàng" detail={count ? count + ' sản phẩm' : undefined} onPress={() => router.push('/cart')} last />
      </Section>
    </View>
  </ScrollView>;

  const name = profile?.full_name ?? user.email ?? '';
  const shortcuts = orderShortcuts(statuses?.owner === user.id ? statuses.list : []);
  const missing = missingProfileFields(profile);
  const hasPassword = user.identities?.some(identity => identity.provider === 'email') ?? true;
  const gender = profile?.gender === 'male' ? 'Nam' : profile?.gender === 'female' ? 'Nữ' : null;
  const edit = () => router.push('/profile/edit' as any);

  return <ScrollView style={styles.screen} contentContainerStyle={[styles.page, { paddingBottom: 32 + tabInset }]}>
    <View style={[styles.hero, styles.heroUser]}>
      <View pointerEvents="none" style={[styles.bubble, styles.bubbleBig]} />
      <View pointerEvents="none" style={[styles.bubble, styles.bubbleSmall]} />
      <View style={styles.heroTop}>
        <View style={styles.avatar}><Text style={styles.avatarText}>{initials(name)}</Text></View>
        <View style={styles.heroInfo}>
          {profile ? <Text style={styles.heroName} numberOfLines={1}>{profile.full_name}</Text>
            : profileLoading ? <ActivityIndicator color="#fff" style={{ alignSelf: 'flex-start' }} /> : null}
          <View style={styles.heroLine}>
            <Ionicons name="mail-outline" size={13} color="rgba(255,255,255,0.85)" />
            <Text style={styles.heroDetail} numberOfLines={1}>{user.email}</Text>
          </View>
          {!!profile?.phone && <View style={styles.heroLine}>
            <Ionicons name="call-outline" size={13} color="rgba(255,255,255,0.85)" />
            <Text style={styles.heroDetail} numberOfLines={1}>{profile.phone}</Text>
          </View>}
          {profile && <View style={styles.rolePill}>
            <Ionicons name={profile.role === 'customer' ? 'diamond-outline' : 'shield-checkmark-outline'} size={11} color={theme.colors.primary} />
            <Text style={styles.rolePillText}>{roleLabel[profile.role] ?? 'Thành viên'}</Text>
          </View>}
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Sửa hồ sơ" onPress={edit} disabled={!profile} hitSlop={6}
          style={({ pressed }) => [styles.editButton, pressed && { backgroundColor: 'rgba(255,255,255,0.32)' }]}>
          <Ionicons name="pencil" size={13} color="#fff" />
          <Text style={styles.editText}>Sửa hồ sơ</Text>
        </Pressable>
      </View>
    </View>

    <View style={styles.body}>
      <View style={[styles.sectionCard, styles.ordersCard]}>
        <Pressable accessibilityRole="button" onPress={() => router.navigate('/orders')} style={styles.ordersHead}>
          <Text style={styles.ordersTitle}>Đơn mua</Text>
          <Text style={styles.ordersLink}>Xem lịch sử</Text>
          <Ionicons name="chevron-forward" size={15} color={theme.colors.muted} />
        </Pressable>
        <View style={styles.shortcuts}>
          {shortcuts.map(item => <Pressable key={item.key} accessibilityRole="button" accessibilityLabel={item.label + (item.count ? ', ' + item.count + ' đơn' : '')}
            onPress={() => router.navigate({ pathname: '/orders', params: { filter: item.filter } })} style={styles.shortcut}>
            <View>
              <Ionicons name={shortcutIcon[item.key]} size={26} color={theme.colors.ink} />
              {item.count > 0 && <View style={styles.shortcutBadge}><Text style={styles.shortcutBadgeText}>{item.count > 99 ? '99+' : item.count}</Text></View>}
            </View>
            <Text style={styles.shortcutLabel} numberOfLines={2}>{item.label}</Text>
          </Pressable>)}
        </View>
      </View>

      {!!error && <Notice tone="danger" action={<Button size="sm" variant="danger" title="Tải lại" loading={profileLoading} onPress={() => { void refreshProfile(); }} />}>{error}</Notice>}
      {missing.length > 0 && <Pressable accessibilityRole="button" onPress={edit} style={styles.tip}>
        <Ionicons name="sparkles-outline" size={20} color={theme.colors.primary} />
        <Text style={styles.tipText}>Thêm {missing.join(' và ')} để đặt hàng nhanh hơn và được gợi ý size chuẩn.</Text>
        <Text style={styles.tipAction}>Cập nhật</Text>
      </Pressable>}

      <Section title="Số đo của tôi">
        <View style={styles.measures}>
          <Measure label="Giới tính" value={gender} onPress={edit} />
          <View style={styles.measureDivider} />
          <Measure label="Chiều cao" value={profile?.height_cm ? profile.height_cm + ' cm' : null} onPress={edit} />
          <View style={styles.measureDivider} />
          <Measure label="Cân nặng" value={profile?.weight_kg ? profile.weight_kg + ' kg' : null} onPress={edit} />
        </View>
      </Section>

      <Section title="Mua sắm">
        <MenuItem icon="bag-handle-outline" label="Giỏ hàng" detail={count ? count + ' sản phẩm' : undefined} onPress={() => router.push('/cart')} />
        <MenuItem icon="notifications-outline" label="Thông báo" badge={unreadCount} onPress={() => router.navigate('/notifications')} />
        <MenuItem icon="chatbubbles-outline" label="Chat với cửa hàng" detail="Hỏi size, đơn hàng" onPress={() => router.push('/chatbot')} />
        <MenuItem icon="star-outline" label="Đánh giá sản phẩm" badge={toReview?.owner === user.id ? toReview.count : 0}
          detail={toReview?.owner === user.id && toReview.count ? 'Chờ đánh giá' : undefined} onPress={() => router.push('/reviews/mine' as any)} />
        <MenuItem icon="shirt-outline" label="Tiếp tục mua sắm" onPress={() => router.push('/products')} last />
      </Section>

      {isStaff && <Section title={profile?.role === 'admin' ? 'Quản trị' : 'Cửa hàng của tôi'}>
        <MenuItem icon="mail-unread-outline" label="Hộp thư khách hàng" badge={staffInbox?.owner === user.id ? staffInbox.waiting : 0}
          detail="Trả lời khách" onPress={() => router.push('/staff/inbox' as any)} last />
      </Section>}

      <Section title="Tài khoản và bảo mật">
        <MenuItem icon="person-outline" label="Thông tin cá nhân" detail={profile?.phone ? undefined : 'Chưa có SĐT'} onPress={edit} />
        <MenuItem icon="lock-closed-outline" label="Đổi mật khẩu" detail={hasPassword ? undefined : 'Tài khoản Google'}
          onPress={() => router.push('/profile/password' as any)} last />
      </Section>

      <Pressable accessibilityRole="button" disabled={signingOut} onPress={() => { void logout(); }}
        style={({ pressed }) => [styles.logout, pressed && { backgroundColor: theme.colors.dangerSoft }]}>
        {signingOut ? <ActivityIndicator color={theme.colors.danger} /> : <Ionicons name="log-out-outline" size={19} color={theme.colors.danger} />}
        <Text style={styles.logoutText}>Đăng xuất</Text>
      </Pressable>
    </View>
  </ScrollView>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.background },
  center: { alignItems: 'center', justifyContent: 'center', gap: 10 },
  page: { paddingBottom: 32 },
  muted: { color: theme.colors.muted, fontSize: 13 },
  hero: { backgroundColor: theme.colors.primary, backgroundImage: theme.gradient.hero, paddingHorizontal: 16, paddingTop: 20, paddingBottom: 48, alignItems: 'center', gap: 6, overflow: 'hidden' },
  heroUser: { alignItems: 'stretch', paddingTop: 22 },
  bubble: { position: 'absolute', borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.09)' },
  bubbleBig: { width: 220, height: 220, right: -70, top: -110 },
  bubbleSmall: { width: 120, height: 120, left: -40, bottom: -70 },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  heroInfo: { flex: 1, minWidth: 0, gap: 4 },
  heroLine: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  avatar: { width: 60, height: 60, borderRadius: 30, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center',
    boxShadow: '0px 0px 0px 3px rgba(255,255,255,0.35)' },
  avatarText: { color: theme.colors.primary, fontSize: 24, fontWeight: '800' },
  guestAvatar: { marginBottom: 4 },
  heroName: { color: '#fff', fontSize: 19, fontWeight: '800' },
  heroSub: { color: 'rgba(255,255,255,0.9)', fontSize: 13, textAlign: 'center', lineHeight: 19 },
  heroDetail: { flexShrink: 1, color: 'rgba(255,255,255,0.92)', fontSize: 13 },
  rolePill: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', marginTop: 2,
    paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, backgroundColor: '#fff' },
  rolePillText: { color: theme.colors.primary, fontSize: 11, fontWeight: '700' },
  editButton: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 11, height: 30, borderRadius: 15,
    backgroundColor: 'rgba(255,255,255,0.2)', alignSelf: 'flex-start' },
  editText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  guestActions: { flexDirection: 'row', gap: 10, marginTop: 10 },
  heroButton: { minWidth: 120, height: 40, borderRadius: 20, borderWidth: 1, borderColor: '#fff', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 },
  heroButtonSolid: { backgroundColor: '#fff' },
  heroButtonText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  heroButtonSolidText: { color: theme.colors.primary, fontWeight: '700', fontSize: 14 },
  body: { paddingHorizontal: 12, marginTop: -30, gap: 12 },
  section: { gap: 6 },
  sectionTitle: { fontSize: 13, fontWeight: '700', color: theme.colors.muted, paddingHorizontal: 4, textTransform: 'uppercase', letterSpacing: 0.3 },
  sectionCard: { backgroundColor: theme.colors.surface, borderRadius: theme.radius.lg, overflow: 'hidden' },
  ordersCard: { paddingBottom: 6, ...theme.shadow.raised },
  ordersHead: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 14, paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.colors.border },
  ordersTitle: { flex: 1, fontSize: 15, fontWeight: '700', color: theme.colors.ink },
  ordersLink: { fontSize: 13, color: theme.colors.muted },
  shortcuts: { flexDirection: 'row', paddingTop: 10 },
  shortcut: { flex: 1, alignItems: 'center', gap: 6, paddingHorizontal: 2, paddingVertical: 4 },
  shortcutLabel: { fontSize: 11, color: theme.colors.text, textAlign: 'center', lineHeight: 14 },
  shortcutBadge: { position: 'absolute', right: -9, top: -5, minWidth: 17, height: 17, borderRadius: 9, paddingHorizontal: 4,
    backgroundColor: theme.colors.primary, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: '#fff' },
  shortcutBadgeText: { color: '#fff', fontSize: 9, fontWeight: '800' },
  tip: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: theme.radius.lg, backgroundColor: theme.colors.primarySoft },
  tipText: { flex: 1, fontSize: 12, lineHeight: 17, color: theme.colors.text },
  tipAction: { fontSize: 13, fontWeight: '700', color: theme.colors.primary },
  measures: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12 },
  measure: { flex: 1, alignItems: 'center', gap: 3 },
  measureValue: { fontSize: 16, fontWeight: '800', color: theme.colors.ink },
  measureEmpty: { color: theme.colors.subtle },
  measureLabel: { fontSize: 12, color: theme.colors.muted },
  measureDivider: { width: StyleSheet.hairlineWidth, height: 30, backgroundColor: theme.colors.border },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 14 },
  menuDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.colors.border },
  menuLabel: { flex: 1, fontSize: 15, color: theme.colors.ink },
  menuDetail: { fontSize: 13, color: theme.colors.muted, maxWidth: 140 },
  menuBadge: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, backgroundColor: theme.colors.primary, alignItems: 'center', justifyContent: 'center' },
  menuBadgeText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  logout: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 48, borderRadius: theme.radius.lg,
    backgroundColor: theme.colors.surface, marginTop: 4 },
  logoutText: { color: theme.colors.danger, fontSize: 15, fontWeight: '700' },
});
