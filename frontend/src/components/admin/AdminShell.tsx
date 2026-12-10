import { useState, type PropsWithChildren } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Redirect, usePathname, useRouter, type Href } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../context/AuthContext';
import { useAdmin } from '../../features/admin/AdminContext';
import { adminReturnPath } from '../../services/admin-access';
import { BrandMark } from '../shop/BrandMark';
import { Text } from '../ui/Text';
import { AdminButton, AdminStatus, adminStyles } from './AdminUI';

const navigation = [
  { path: '/admin', title: 'Tổng quan', icon: 'grid-outline' },
  { path: '/admin/orders', title: 'Đơn hàng', icon: 'receipt-outline' },
  { path: '/admin/inventory', title: 'Tồn kho', icon: 'cube-outline' },
  { path: '/admin/receipts', title: 'Nhập kho', icon: 'download-outline' },
  { path: '/admin/stock-operations', title: 'Xuất / điều chỉnh', icon: 'swap-vertical-outline' },
  { path: '/admin/inbox', title: 'Hộp thư', icon: 'chatbubbles-outline' },
  { path: '/admin/products', title: 'Sản phẩm', icon: 'pricetags-outline' },
] as const;

export function AdminShell({ children }: PropsWithChildren) {
  const { user, initializing, signOut } = useAuth();
  const { context, loading, error, refresh, branchId, selectBranch } = useAdmin();
  const pathname = usePathname();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [leaving, setLeaving] = useState(false);
  const [failure, setFailure] = useState('');
  const wide = width >= 1000;
  async function logout() {
    if (leaving) return;
    setLeaving(true); setFailure('');
    try { await signOut(); router.replace('/admin/login' as Href); }
    catch { setFailure('Chưa đăng xuất được. Vui lòng thử lại.'); }
    finally { setLeaving(false); }
  }
  if (!initializing && !user) return <Redirect href={{ pathname: '/admin/login', params: { next: adminReturnPath(pathname) } } as Href} />;
  if (initializing || (loading && !context)) return <View style={styles.full}><AdminStatus loading /></View>;
  if (!context) return <View style={styles.full}><View style={styles.denied}>
    <BrandMark size={60} /><Text style={adminStyles.title}>Chưa có quyền truy cập</Text>
    <Text style={adminStyles.description}>{error ?? 'Dùng tài khoản admin hoặc nhân viên được phân công chi nhánh.'}</Text>
    <AdminButton title="Kiểm tra lại quyền" onPress={() => { void refresh(); }} />
    <AdminButton title={leaving ? 'Đang đăng xuất…' : 'Đăng nhập tài khoản khác'} disabled={leaving} onPress={() => { void logout(); }} />
    {!!failure && <Text accessibilityRole="alert" style={adminStyles.description}>{failure}</Text>}
  </View></View>;
  return <>
    {loading && <View style={[styles.full, { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, zIndex: 10 }]}><AdminStatus loading /></View>}
    <View pointerEvents={loading ? 'none' : 'auto'} style={[styles.root, loading && { opacity: 0 }, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
    <View style={[styles.navigation, wide ? styles.sidebar : styles.mobileNav]}>
      <View style={styles.brand}><BrandMark size={42} />{wide && <View>
        <Text style={styles.brandTitle}>Cloud</Text><Text style={styles.brandSubtitle}>Không gian quản trị</Text>
      </View>}</View>
      {wide && <Text style={styles.navCaption}>VẬN HÀNH</Text>}
      <View style={[styles.links, !wide && styles.mobileLinks]}>
        {navigation.filter(item => item.path !== '/admin/products' || context.role === 'admin').map(item => {
          const active = item.path === '/admin' ? pathname === '/admin' || pathname === '/admin/' : pathname.startsWith(item.path);
          return <Pressable key={item.path} accessibilityRole="link" accessibilityLabel={item.title} accessibilityState={{ selected: active }}
            onPress={() => router.push(item.path as Href)} style={[styles.navItem, active && styles.activeItem]}>
            <Ionicons name={item.icon} size={21} color={active ? '#fff' : '#B9C7DE'} />
            {wide && <Text style={[styles.navLabel, active && { color: '#fff' }]}>{item.title}</Text>}
          </Pressable>;
        })}
      </View>
      {wide && <View style={styles.sidebarBottom}><View style={styles.scopeIcon}><Ionicons name="shield-checkmark-outline" color="#BBD0FF" size={22} /></View>
        <Text style={styles.scopeTitle}>{context.role === 'admin' ? 'Quản trị hệ thống' : 'Nhân viên chi nhánh'}</Text>
        <Text style={styles.scopeDescription}>{context.role === 'admin' ? 'Theo dõi và quản lý mọi chi nhánh.' : context.branches[0]?.name}</Text>
        <Pressable accessibilityRole="link" onPress={() => router.push('/')}><Text style={styles.storeLink}>Mở cửa hàng Cloud</Text></Pressable>
      </View>}
    </View>
    <View style={styles.workspace}>
      <View style={styles.topbar}>
        <View><Text style={styles.workspaceLabel}>CLOUD WORKSPACE</Text>
          <Text style={styles.workspaceTitle}>{context.role === 'admin' ? 'Toàn hệ thống' : context.branches[0]?.name}</Text></View>
        <View style={adminStyles.row}><View style={styles.avatar}><Text style={styles.avatarText}>{context.full_name.trim().charAt(0).toUpperCase()}</Text></View>
          <View><Text style={styles.userName}>{context.full_name}</Text><Text style={adminStyles.description}>{context.role === 'admin' ? 'Admin' : 'Nhân viên'}</Text></View>
          <AdminButton title={leaving ? 'Đang thoát…' : 'Đăng xuất'} disabled={leaving} onPress={() => { void logout(); }} />
        </View>
      </View>
      {!!failure && <Text accessibilityRole="alert" style={{ padding: 16, color: '#B32642' }}>{failure}</Text>}
      {!pathname.startsWith('/admin/products') ? <View style={styles.scopeBar}>
        <Text style={styles.scopeLabel}>Phạm vi dữ liệu</Text>
        {context.role === 'admin' ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.branchOptions}>
          {[{ id: null, name: 'Tất cả chi nhánh' }, ...context.branches].map(branch => <Pressable key={branch.id ?? 'all'}
            accessibilityRole="button" accessibilityState={{ selected: branch.id === branchId }}
            onPress={() => selectBranch(branch.id)} style={[styles.branchChip, branch.id === branchId && styles.branchChipOn]}>
            <Text style={[styles.branchText, branch.id === branchId && { color: '#1D63F0' }]}>{branch.name}</Text>
          </Pressable>)}
        </ScrollView> : <View style={styles.lockedBranch}><Ionicons name="lock-closed-outline" size={16} color="#2858B7" />
          <Text style={styles.branchText}>{context.branches[0]?.name}</Text></View>}
      </View> : <View style={styles.scopeBar}><Text style={styles.scopeLabel}>Danh mục sản phẩm dùng chung toàn hệ thống</Text></View>}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1 }}>{children}</ScrollView>
    </View>
  </View></>;
}
const styles = StyleSheet.create({
  root: { flex: 1, flexDirection: 'row', backgroundColor: '#F5F7FC' },
  full: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#F5F7FC' },
  denied: { width: '100%', maxWidth: 500, padding: 32, gap: 20 },
  navigation: { backgroundColor: '#12213A' }, sidebar: { width: 250, padding: 24 }, mobileNav: { width: 84, paddingVertical: 18, paddingHorizontal: 8 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 40, overflow: 'hidden' },
  brandTitle: { fontSize: 26, lineHeight: 32, color: '#fff', fontWeight: '700' },
  brandSubtitle: { fontSize: 14, lineHeight: 20, color: '#A1B2CF' },
  navCaption: { color: '#8E9EBA', fontSize: 14, letterSpacing: 1.4, marginBottom: 14 },
  links: { gap: 10 }, mobileLinks: { gap: 12 },
  navItem: { minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 13, borderRadius: 11, padding: 13 },
  activeItem: { backgroundColor: '#1D63F0' }, navLabel: { fontSize: 16, color: '#B9C7DE', flexShrink: 1 },
  sidebarBottom: { marginTop: 'auto', paddingTop: 40, gap: 10 },
  scopeIcon: { backgroundColor: '#213856', alignSelf: 'flex-start', padding: 10, borderRadius: 12 },
  scopeTitle: { fontSize: 16, fontWeight: '600', color: '#E5EEFF' },
  scopeDescription: { fontSize: 14, lineHeight: 22, color: '#A1B2CF' },
  storeLink: { color: '#C9D9F6', fontSize: 14, marginTop: 12, textDecorationLine: 'underline' },
  workspace: { flex: 1, minWidth: 0 },
  topbar: { paddingHorizontal: 28, paddingVertical: 18, backgroundColor: '#fff', borderBottomWidth: 1,
    borderBottomColor: '#E4EAF4', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap' },
  workspaceLabel: { fontSize: 12, color: '#63718A', letterSpacing: 1.3, marginBottom: 5 },
  workspaceTitle: { fontSize: 18, color: '#263A59', fontWeight: '600' },
  avatar: { width: 40, height: 40, borderRadius: 12, backgroundColor: '#E9EEFF', alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 18, fontWeight: '600', color: '#405BD8' }, userName: { fontSize: 14, color: '#263A59', fontWeight: '600' },
  scopeBar: { paddingVertical: 16, paddingHorizontal: 28, borderBottomWidth: 1, borderBottomColor: '#E4EAF4', gap: 12 },
  scopeLabel: { fontSize: 14, fontWeight: '600', color: '#63718A' }, branchOptions: { gap: 8 },
  branchChip: { minHeight: 42, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 9, backgroundColor: '#fff', borderWidth: 1, borderColor: '#DCE3EF' },
  branchChipOn: { backgroundColor: '#E8F0FF', borderColor: '#9EBDF9' }, branchText: { fontSize: 14, fontWeight: '500', color: '#263A59' },
  lockedBranch: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', paddingVertical: 9, paddingHorizontal: 12, borderRadius: 9, backgroundColor: '#E8F0FF' },
});
