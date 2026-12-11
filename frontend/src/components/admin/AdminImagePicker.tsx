import { Text } from '../ui/Text';
import { adminStyles } from './AdminUI';
export type ImagePickerProps = { disabled: boolean; onPick: (files: File[]) => void };
export function AdminImagePicker(_props: ImagePickerProps) {
  return <Text style={adminStyles.description}>Mở web quản trị trên trình duyệt để tải ảnh từ máy.</Text>;
}
