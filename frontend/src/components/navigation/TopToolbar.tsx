import { useState } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter, useGlobalSearchParams, usePathname } from 'expo-router';
import { Keyboard, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { fonts, Text } from '../ui/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCart } from '../../context/CartContext';
import { BrandMark } from '../shop/BrandMark';
import { theme } from '../../theme/theme';
import { useLogicalBack } from '../../navigation/useLogicalBack';

function SearchField({ initialQuery }: { initialQuery: string }) {
  const router = useRouter();
  const [query, setQuery] = useState(initialQuery);
  function search() {
    Keyboard.dismiss();
    router.navigate({ pathname: '/products', params: { q: query.trim() } });
  }
  // Short-video-app style: flat grey box, bold magnifier, brand-blue caret, and a blue text action after a thin divider.
  return <View style={styles.search}>
    <Ionicons name="search-outline" size={19} color={theme.colors.ink} style={styles.searchIcon} />
    <TextInput accessibilityLabel="Nhập từ khóa tìm kiếm" placeholder="Tìm sản phẩm" placeholderTextColor={theme.colors.muted}
      value={query} onChangeText={setQuery} onSubmitEditing={search} returnKeyType="search"
      selectionColor={theme.colors.primary} cursorColor={theme.colors.primary}
      autoCapitalize="none" autoCorrect={false} style={styles.input} />
    {!!query && <Pressable accessibilityRole="button" accessibilityLabel="Xóa từ khóa tìm kiếm" hitSlop={6}
      onPress={() => { setQuery(''); router.navigate({ pathname: '/products', params: { q: '' } }); }} style={styles.clear}>
      <Ionicons name="close-circle" size={17} color={theme.colors.subtle} />
    </Pressable>}
    <View style={styles.searchDivider} />
    <Pressable accessibilityRole="button" accessibilityLabel="Tìm kiếm sản phẩm" onPress={search} hitSlop={6}
      style={({ pressed }) => [styles.searchButton, pressed && { opacity: 0.6 }]}>
      <Text style={styles.searchButtonText}>Tìm kiếm</Text>
    </Pressable>
  </View>;
}
export function TopToolbar({ backDisabled = false }: { backDisabled?: boolean }) {
  const router = useRouter();
  const goBack = useLogicalBack(backDisabled);
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const { q } = useGlobalSearchParams<{ q?: string | string[] }>();
  const { count } = useCart();
  const query = Array.isArray(q) ? q[0] ?? '' : q ?? '';
  const isMainTab = ['/', '/orders', '/notifications', '/account'].includes(pathname);
  return <View style={[styles.container, { paddingTop: insets.top, paddingLeft: Math.max(12, insets.left), paddingRight: Math.max(12, insets.right) }]}>
    <View style={styles.row}>
      {isMainTab ? <Pressable accessibilityRole="button" accessibilityLabel="Về trang chủ" onPress={() => router.navigate('/')} style={styles.brand}>
        <BrandMark size={36} />
      </Pressable> : <Pressable accessibilityRole="button" accessibilityLabel="Quay lại" style={styles.iconButton}
        disabled={backDisabled} onPress={goBack}>
        <Ionicons name="arrow-back" size={24} color={theme.colors.ink} />
      </Pressable>}
      <SearchField key={query} initialQuery={query} />
      <Pressable accessibilityRole="button" accessibilityLabel={'Giỏ hàng, ' + count + ' sản phẩm'}
        accessibilityState={{ selected: pathname === '/cart' }} style={styles.iconButton}
        onPress={() => { Keyboard.dismiss(); router.navigate('/cart'); }}>
        <Ionicons name={pathname === '/cart' ? 'bag-handle' : 'bag-handle-outline'} size={25} color={theme.colors.ink} />
        {count > 0 && <View pointerEvents="none" style={styles.badge}><Text style={styles.badgeText}>{count > 99 ? '99+' : count}</Text></View>}
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Chat với cửa hàng" accessibilityState={{ selected: pathname === '/chatbot' }}
        style={styles.iconButton} onPress={() => { Keyboard.dismiss(); router.navigate('/chatbot'); }}>
        <Ionicons name={pathname === '/chatbot' ? 'chatbubbles' : 'chatbubbles-outline'} size={25} color={theme.colors.ink} />
      </Pressable>
    </View>
  </View>;
}
const styles = StyleSheet.create({
  container: { backgroundColor: theme.colors.surface, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.colors.border },
  row: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 8, minHeight: 60 },
  search: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', height: 38, marginRight: 4, paddingLeft: 10,
    borderRadius: 6, backgroundColor: '#F1F1F2' },
  searchIcon: { marginRight: 6 },
  searchDivider: { width: 1, height: 16, backgroundColor: theme.colors.borderStrong },
  searchButton: { height: 38, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center' },
  searchButtonText: { color: theme.colors.primary, fontSize: 14, fontWeight: '700' },
  // outlineStyle: the field already shows focus with its blue border, so drop the browser's inner outline on web
  input: { flex: 1, minWidth: 0, height: '100%', paddingVertical: 0, fontSize: 14, fontFamily: fonts.regular, color: theme.colors.ink, outlineStyle: 'none' } as never,
  clear: { width: 30, height: 40, justifyContent: 'center', alignItems: 'center' },
  brand: { marginRight: 6 },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: theme.radius.pill },
  badge: { position: 'absolute', right: 0, top: 0, borderRadius: 10, minWidth: 18, height: 18, paddingHorizontal: 3, backgroundColor: theme.colors.primary,
    alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: '#fff' },
  badgeText: { color: '#fff', fontSize: 10, fontWeight: '700' },
});
