import { Slot } from 'expo-router';
import { AdminShell } from '../../../components/admin/AdminShell';

export default function WorkspaceLayout() {
  return <AdminShell><Slot /></AdminShell>;
}
