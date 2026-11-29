import type { ReactNode } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLogicalBack } from '../../navigation/useLogicalBack';
import { theme } from '../../theme/theme';
import { Text } from '../ui/Text';

/** Plain screen header (back, title, optional subtitle with a status dot, right-side actions) for chat screens. */
export function TitleHeader({ title, subtitle, online, right, icon }: {
  title: string; subtitle?: string; online?: boolean; right?: ReactNode; icon?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const goBack = useLogicalBack(false);
  return <View style={[styles.container, { paddingTop: insets.top, paddingLeft: Math.max(8, insets.left), paddingRight: Math.max(12, insets.right) }]}>
    <View style={styles.row}>
      <Pressable accessibilityRole="button" accessibilityLabel="Quay lại" onPress={goBack} style={styles.back}>
        <Ionicons name="arrow-back" size={24} color={theme.colors.ink} />
      </Pressable>
      {icon}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text accessibilityRole="header" style={styles.title} numberOfLines={1}>{title}</Text>
        {!!subtitle && <View style={styles.subRow}>
          {online !== undefined && <View style={[styles.dot, online && styles.dotOn]} />}
          <Text style={styles.subtitle} numberOfLines={1}>{subtitle}</Text>
        </View>}
      </View>
      {right}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  container: { backgroundColor: theme.colors.surface, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.colors.border },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 58 },
  back: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20 },
  title: { fontSize: 16, fontWeight: '700', color: theme.colors.ink },
  subRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 1 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: theme.colors.subtle },
  dotOn: { backgroundColor: theme.colors.success },
  subtitle: { fontSize: 12, color: theme.colors.muted },
});
