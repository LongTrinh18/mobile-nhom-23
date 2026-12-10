import { useSyncExternalStore } from 'react';
import { Slot } from 'expo-router';
import { View } from 'react-native';
import { AdminStatus } from '../../components/admin/AdminUI';
import { AdminProvider } from '../../features/admin/AdminContext';

const subscribe = () => () => {};
const clientSnapshot = () => true;
const serverSnapshot = () => false;

export default function AdminLayout() {
  // Private screens need browser auth/viewport state. Keep static HTML and hydration identical.
  const hydrated = useSyncExternalStore(subscribe, clientSnapshot, serverSnapshot);
  if (!hydrated) return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F5F7FC' }}>
    <AdminStatus loading />
  </View>;
  return <AdminProvider><Slot /></AdminProvider>;
}
