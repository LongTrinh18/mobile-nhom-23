import type { PropsWithChildren } from 'react';
import { View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useAdmin } from '../../features/admin/AdminContext';
import { Text } from '../ui/Text';
import { AdminButton, adminStyles } from './AdminUI';

export function AdminCatalogGuard({ children }: PropsWithChildren) {
  const { context } = useAdmin();
  const router = useRouter();
  if (context?.role !== 'admin') return <View style={adminStyles.page}>
    <Text style={adminStyles.title}>Chỉ dành cho Admin</Text>
    <Text style={adminStyles.description}>Tài khoản của bạn không được quản lý sản phẩm, SKU và hình ảnh.</Text>
    <AdminButton title="Về tổng quan" onPress={() => router.replace('/admin' as Href)} />
  </View>;
  return children;
}
