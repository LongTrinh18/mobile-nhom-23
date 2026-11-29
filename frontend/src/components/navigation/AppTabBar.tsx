import { useEffect, useState } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, View } from 'react-native';
import type { BottomTabBarProps } from 'expo-router/tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from '../ui/Text';
import { theme } from '../../theme/theme';

/** Height of the floating pill. */
export const TAB_BAR_HEIGHT = 52;
/** Space between the pill and the bottom edge (on top of the home-indicator area). */
const bottomGap = (inset: number) => Math.max(inset, 0) + 10;

/**
 * The pill floats over the screen (translucent), so tab screens add this much space at the end of their scroll
 * content to keep the last item visible above it.
 */
export function useTabBarInset() {
  return TAB_BAR_HEIGHT + bottomGap(useSafeAreaInsets().bottom) + 6;
}

function useKeyboardShown() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setShown(true));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setShown(false));
    return () => { show.remove(); hide.remove(); };
  }, []);
  return shown;
}

/**
 * Floating, rounded and translucent bottom bar: a slim frosted pill above the bottom edge, hairline border,
 * outline icons; the active tab uses the filled icon and a darker label. Content scrolls underneath it.
 * Press handling mirrors expo-router's BottomTabBar: emit tabPress, then navigate unless prevented.
 */
export function AppTabBar({ state, descriptors, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const keyboardShown = useKeyboardShown();
  if (keyboardShown) return null;
  return <View pointerEvents="box-none" style={[styles.wrap, { bottom: bottomGap(insets.bottom),
    left: Math.max(insets.left, 16), right: Math.max(insets.right, 16) }]}>
    <View role="tablist" style={styles.pill}>
      {state.routes.map((route, index) => {
        const { options } = descriptors[route.key];
        const focused = index === state.index;
        const label = typeof options.title === 'string' ? options.title : route.name;
        const badge = options.tabBarBadge;
        const onPress = () => {
          const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!focused && !event.defaultPrevented) navigateToTab(route.key);
        };
        return <Pressable key={route.key} role="tab" accessibilityRole="tab" accessibilityState={{ selected: focused }}
          accessibilityLabel={options.tabBarAccessibilityLabel ?? label} onPress={onPress}
          onLongPress={() => emitter.emit({ type: 'tabLongPress', target: route.key })}
          style={({ pressed }) => [styles.item, pressed && styles.itemPressed]}>
          <View>
            {options.tabBarIcon?.({ focused, color: focused ? theme.colors.ink : theme.colors.text, size: 24 })}
            {badge != null && badge !== '' && <View pointerEvents="none" style={styles.badge}>
              <Text style={styles.badgeText}>{badge}</Text>
            </View>}
          </View>
          <Text style={[styles.label, focused && styles.labelOn]} numberOfLines={1}>{label}</Text>
        </Pressable>;
      })}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute' },
  pill: {
    flexDirection: 'row', height: TAB_BAR_HEIGHT, borderRadius: TAB_BAR_HEIGHT / 2, paddingHorizontal: 4, overflow: 'hidden',
    backgroundColor: 'rgba(255, 255, 255, 0.82)',
    borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(22, 24, 35, 0.10)',
    boxShadow: '0px 4px 18px rgba(22, 24, 35, 0.10)',
    // web: frosted glass behind the pill (ignored on Android / iOS, where the translucent white is enough)
    backdropFilter: 'blur(16px) saturate(180%)',
  } as never,
  item: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 1 },
  itemPressed: { opacity: 0.5 },
  label: { fontSize: 10, color: theme.colors.text, fontWeight: '500' },
  labelOn: { color: theme.colors.ink, fontWeight: '700' },
  badge: { position: 'absolute', top: -4, right: -10, minWidth: 17, height: 17, borderRadius: 9, paddingHorizontal: 4,
    backgroundColor: theme.colors.primary, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: '#fff' },
  badgeText: { color: '#fff', fontSize: 9, fontWeight: '800', lineHeight: 12 },
});
