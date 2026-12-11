import { useLocalSearchParams } from 'expo-router';
import { AdminCatalogGuard } from '../../../../../components/admin/AdminCatalogGuard';
import { AdminProductEditor } from '../../../../../features/admin/AdminProductEditor';
import { firstParam } from '../../../../../navigation/routes';
export default function EditProductPage() {
  const params = useLocalSearchParams();
  return <AdminCatalogGuard><AdminProductEditor productId={firstParam(params.id)} /></AdminCatalogGuard>;
}
