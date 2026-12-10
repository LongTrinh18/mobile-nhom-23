import { View } from 'react-native';
import { Text } from '../ui/Text';
import { adminStyles } from './AdminUI';
import type { SelectProps } from './AdminSelect';
export function AdminSelect({ label, value, options, onChange, disabled }: SelectProps) {
  return <View style={{ gap: 8 }}><Text style={adminStyles.headerText}>{label}</Text>
    <select aria-label={label} value={value} disabled={disabled} onChange={event => onChange(event.target.value)}
      style={{ minHeight: 48, width: '100%', maxWidth: '100%', padding: '10px 12px', border: '1px solid #DCE3EF', borderRadius: 10,
        fontSize: 15, fontFamily: 'TikTokSans_400Regular, sans-serif', color: '#263A59', background: disabled ? '#F5F7FC' : '#fff' }}>
      <option value="">Chọn {label.toLowerCase()}</option>
      {options.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
    </select>
  </View>;
}
