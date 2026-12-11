import { ScrollView, View } from 'react-native';
import { Text } from '../ui/Text';
import { AdminButton, adminStyles } from './AdminUI';
export type SelectProps = { label: string; value: string; options: { value: string; label: string }[]; onChange: (value: string) => void; disabled?: boolean };
export function AdminSelect({ label, value, options, onChange, disabled }: SelectProps) {
  return <View style={{ gap: 8 }}><Text style={adminStyles.headerText}>{label}</Text>
    <ScrollView horizontal contentContainerStyle={{ gap: 8 }}>{options.map(item =>
      <AdminButton key={item.value} title={item.label} disabled={disabled} primary={value === item.value} onPress={() => onChange(item.value)} />)}</ScrollView>
  </View>;
}
