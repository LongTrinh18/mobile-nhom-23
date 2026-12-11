import { View } from 'react-native';
import { Text } from '../ui/Text';
import { adminStyles } from './AdminUI';
import type { ImagePickerProps } from './AdminImagePicker';
export function AdminImagePicker({ disabled, onPick }: ImagePickerProps) {
  return <View style={{ gap: 10 }}>
    <Text style={adminStyles.headerText}>Tải ảnh sản phẩm</Text>
    <input type="file" aria-label="Chọn ảnh sản phẩm" accept="image/jpeg,image/png,image/webp" multiple disabled={disabled}
      style={{ maxWidth: '100%', padding: 12, background: '#F5F7FC', borderRadius: 10, fontSize: 14 }}
      onChange={event => { const files = Array.from(event.target.files ?? []); event.target.value = ''; if (files.length) onPick(files); }} />
    <Text style={adminStyles.description}>JPEG, PNG hoặc WebP · Tối đa 5 MB/ảnh và 30 ảnh/sản phẩm.</Text>
  </View>;
}
