import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router';
import { AppTabBar } from '../../components/navigation/AppTabBar';
import { TopToolbar } from '../../components/navigation/TopToolbar';
import { useNotifications } from '../../context/NotificationsContext';
import { theme } from '../../theme/theme';

export const unstable_settings = { anchor: 'index' };

export default function MainTabsLayout() {
  const { unreadCount } = useNotifications();
  return <Tabs backBehavior="initialRoute" tabBar={props => <AppTabBar {...props} />} screenOptions={{
    header: () => <TopToolbar />,
  }}>
    <Tabs.Screen name="index" options={{ title: 'Trang chủ', tabBarAccessibilityLabel: 'Trang chủ',
      tabBarIcon: ({ focused, size }) => <Ionicons name={focused ? 'home' : 'home-outline'} size={size} color={focused ? theme.colors.ink : theme.colors.text} /> }} />
    <Tabs.Screen name="orders" options={{ title: 'Đơn hàng', tabBarAccessibilityLabel: 'Đơn hàng',
      tabBarIcon: ({ focused, size }) => <Ionicons name={focused ? 'receipt' : 'receipt-outline'} size={size} color={focused ? theme.colors.ink : theme.colors.text} /> }} />
    <Tabs.Screen name="notifications" options={{ title: 'Thông báo',
      tabBarAccessibilityLabel: unreadCount ? `Thông báo, ${unreadCount} chưa đọc` : 'Thông báo',
      tabBarBadge: unreadCount ? (unreadCount > 99 ? '99+' : unreadCount) : undefined,
      tabBarIcon: ({ focused, size }) => <Ionicons name={focused ? 'notifications' : 'notifications-outline'} size={size} color={focused ? theme.colors.ink : theme.colors.text} /> }} />
    <Tabs.Screen name="account" options={{ title: 'Tôi', tabBarAccessibilityLabel: 'Tôi, tài khoản',
      tabBarIcon: ({ focused, size }) => <Ionicons name={focused ? 'person' : 'person-outline'} size={size} color={focused ? theme.colors.ink : theme.colors.text} /> }} />
  </Tabs>;
}
