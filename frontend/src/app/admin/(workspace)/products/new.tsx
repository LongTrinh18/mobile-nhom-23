import { AdminCatalogGuard } from '../../../../components/admin/AdminCatalogGuard';
import { AdminProductEditor } from '../../../../features/admin/AdminProductEditor';
export default function NewProductPage() { return <AdminCatalogGuard><AdminProductEditor /></AdminCatalogGuard>; }
