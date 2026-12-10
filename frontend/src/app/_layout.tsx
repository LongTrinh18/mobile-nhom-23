import { useEffect } from 'react';
import { Platform } from 'react-native';
import { TikTokSans_400Regular, TikTokSans_500Medium, TikTokSans_600SemiBold, useFonts } from '@expo-google-fonts/tiktok-sans';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { TopToolbar } from '../components/navigation/TopToolbar';
import { AppFontsReadyContext } from '../components/ui/Text';
import { AuthProvider } from '../context/AuthContext';
import { CartProvider } from '../context/CartContext';
import { NotificationsProvider } from '../context/NotificationsContext';
import { RecentViewProvider } from '../context/RecentViewContext';
import { installWebFocusStyle } from '../lib/web-focus';
import { theme } from '../theme/theme';

void SplashScreen.preventAutoHideAsync().catch(() => {});

// Browser deep links use history directly; the native back stack still anchors to the shop.
export const unstable_settings = Platform.OS === 'web' ? {} : { anchor: '(tabs)' };
export default function RootLayout() {
  // The native splash stays up until fonts are ready (or failed: then the system font is used).
  // Always render the navigator: returning null here makes Expo Router drop deep links such as
  // shared product URLs and the Google sign-in callback.
  const [fontsLoaded, fontError] = useFonts({ TikTokSans_400Regular, TikTokSans_500Medium, TikTokSans_600SemiBold });
  const ready = fontsLoaded || Boolean(fontError);
  useEffect(() => { if (ready) void SplashScreen.hideAsync().catch(() => {}); }, [ready]);
  useEffect(() => { installWebFocusStyle(); }, []);
  return <AppFontsReadyContext.Provider value={fontsLoaded}><SafeAreaProvider><AuthProvider><NotificationsProvider><CartProvider><RecentViewProvider>
    <StatusBar style="dark" />
    <Stack screenOptions={{ header: () => <TopToolbar />, gestureEnabled: false, contentStyle: { backgroundColor: theme.colors.background } }}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="admin" options={{ headerShown: false }} />
      <Stack.Screen name="products/index" /><Stack.Screen name="products/[id]" />
      <Stack.Screen name="cart" /><Stack.Screen name="checkout" /><Stack.Screen name="checkout/success" />
      <Stack.Screen name="auth/callback" options={{ headerShown: false }} /><Stack.Screen name="chatbot" /><Stack.Screen name="auth/login" /><Stack.Screen name="auth/register" />
      <Stack.Screen name="profile/edit" /><Stack.Screen name="profile/password" />
      <Stack.Screen name="staff/inbox" /><Stack.Screen name="staff/chat/[id]" />
      <Stack.Screen name="reviews/[productId]" /><Stack.Screen name="reviews/write" /><Stack.Screen name="reviews/mine" />
    </Stack>
  </RecentViewProvider></CartProvider></NotificationsProvider></AuthProvider></SafeAreaProvider></AppFontsReadyContext.Provider>;
}
