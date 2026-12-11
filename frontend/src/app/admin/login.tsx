import { useState } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Redirect, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { signInAdmin, adminErrorMessage } from '../../api/adminWorkspaceApi';
import { BrandMark } from '../../components/shop/BrandMark';
import { Input } from '../../components/shop/Input';
import { Text } from '../../components/ui/Text';
import { AdminButton, AdminStatus, adminStyles } from '../../components/admin/AdminUI';
import { useAuth } from '../../context/AuthContext';
import { useAdmin } from '../../features/admin/AdminContext';
import { hasSupabaseConfig } from '../../lib/supabase';
import { adminReturnPath } from '../../services/admin-access';

export default function AdminLoginScreen() {
  const params = useLocalSearchParams();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { user, initializing, signOut } = useAuth();
  const { context, loading, error, refresh } = useAdmin();
  const next = adminReturnPath(Array.isArray(params.next) ? params.next[0] : params.next);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const emailError = !/^\S+@\S+\.\S+$/.test(email.trim()) ? 'Nhập email hợp lệ.' : '';
  const passwordError = !password ? 'Nhập mật khẩu của bạn.' : '';
  async function login() {
    setSubmitted(true); setFailure('');
    if (busy || emailError || passwordError) return;
    setBusy(true);
    try {
      await signInAdmin(email, password);
      await refresh();
      router.replace(next as Href);
    } catch (error) { setFailure(adminErrorMessage(error)); }
    finally { setBusy(false); }
  }
  async function switchAccount() {
    setBusy(true); setFailure('');
    try { await signOut(); } catch (error) { setFailure(adminErrorMessage(error)); }
    finally { setBusy(false); }
  }
  if (context && user && !busy) return <Redirect href={next as Href} />;
  return <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    {width >= 1000 && <View style={styles.hero}>
      <View style={styles.heroBrand}><BrandMark size={54} /><Text style={styles.brandName}>Cloud</Text></View>
      <View style={styles.heroCopy}>
        <View style={styles.workspaceTag}><Text style={styles.tagText}>CLOUD WORKSPACE</Text></View>
        <Text accessibilityRole="header" style={styles.heroTitle}>Vận hành liền mạch.{"\n"}Kết nối mọi chi nhánh.</Text>
        <Text style={styles.heroBody}>Một không gian để theo dõi đơn hàng và tồn kho, với dữ liệu đúng phạm vi công việc của bạn.</Text>
        <View style={styles.feature}><Ionicons name="storefront-outline" size={24} color="#D5E4FF" /><Text style={styles.featureText}>Tập trung toàn hệ thống cho admin</Text></View>
        <View style={styles.feature}><Ionicons name="shield-checkmark-outline" size={24} color="#D5E4FF" /><Text style={styles.featureText}>Phạm vi riêng cho từng chi nhánh</Text></View>
      </View>
      <Text style={styles.heroFooter}>Cloud · Không gian làm việc của đội ngũ cửa hàng</Text>
    </View>}
    <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.formArea} keyboardShouldPersistTaps="handled">
      <View style={styles.form}>
        {width < 1000 && <BrandMark size={56} />}
        <Text style={styles.eyebrow}>QUẢN TRỊ CỬA HÀNG</Text>
        <Text accessibilityRole="header" style={styles.heading}>Chào mừng trở lại</Text>
        <Text style={styles.intro}>Đăng nhập bằng tài khoản được cấp để bắt đầu ca làm việc.</Text>
        {initializing || (user && loading && !busy) ? <AdminStatus loading /> : <>
          {!!(failure || (user && error)) && <View accessibilityRole="alert" style={styles.error}>
            <Ionicons name="alert-circle-outline" size={21} color="#B32642" />
            <Text style={styles.errorText}>{failure || error}</Text>
          </View>}
          <Input label="Email công việc" placeholder="ban@cloud.vn" value={email} onChangeText={setEmail}
            autoCapitalize="none" autoComplete="email" keyboardType="email-address" error={submitted ? emailError : undefined} />
          <Input label="Mật khẩu" placeholder="Nhập mật khẩu" value={password} onChangeText={setPassword}
            autoCapitalize="none" autoComplete="current-password" secureTextEntry error={submitted ? passwordError : undefined}
            returnKeyType="go" onSubmitEditing={() => { void login(); }} />
          <AdminButton title={busy ? 'Đang đăng nhập…' : 'Đăng nhập quản trị'} primary disabled={busy || !hasSupabaseConfig} onPress={() => { void login(); }} />
          {!!user && !context && <AdminButton title="Đăng xuất tài khoản hiện tại" disabled={busy} onPress={() => { void switchAccount(); }} />}
          {!hasSupabaseConfig && <Text style={styles.errorText}>Đăng nhập chưa được cấu hình. Vui lòng liên hệ quản trị viên.</Text>}
        </>}
        <View style={styles.footer}><Ionicons name="lock-closed-outline" size={17} color="#63718A" />
          <Text style={adminStyles.description}>Dữ liệu hiển thị theo quyền được phân công.</Text></View>
        <AdminButton title="Về cửa hàng Cloud" onPress={() => router.replace('/')} />
      </View>
    </ScrollView>
  </KeyboardAvoidingView>;
}
const styles = StyleSheet.create({
  root: { flex: 1, flexDirection: 'row', backgroundColor: '#F7F9FE' },
  hero: { width: '47%', backgroundColor: '#163D93', padding: 52, justifyContent: 'space-between', overflow: 'hidden' },
  heroBrand: { flexDirection: 'row', gap: 14, alignItems: 'center' }, brandName: { fontSize: 32, fontWeight: '700', color: '#fff' },
  heroCopy: { gap: 28, paddingVertical: 50 }, workspaceTag: { alignSelf: 'flex-start', backgroundColor: '#3157AA', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 8 },
  tagText: { fontSize: 12, letterSpacing: 1.5, color: '#E1E9FF', fontWeight: '600' },
  heroTitle: { fontSize: 44, lineHeight: 58, color: '#fff', fontWeight: '700' },
  heroBody: { maxWidth: 460, fontSize: 18, lineHeight: 29, color: '#D3DFF6' },
  feature: { flexDirection: 'row', alignItems: 'center', gap: 14 }, featureText: { fontSize: 16, lineHeight: 25, color: '#E1E9FF', flexShrink: 1 },
  heroFooter: { fontSize: 14, lineHeight: 22, color: '#B8C9EC' },
  formArea: { flexGrow: 1, padding: 28, justifyContent: 'center', alignItems: 'center' },
  form: { width: '100%', maxWidth: 430, gap: 22, paddingVertical: 26 },
  eyebrow: { fontSize: 12, letterSpacing: 1.8, color: '#1D63F0', fontWeight: '600' },
  heading: { fontSize: 34, lineHeight: 44, color: '#15233D', fontWeight: '700' },
  intro: { fontSize: 16, lineHeight: 26, color: '#63718A', marginBottom: 12 },
  error: { padding: 14, borderRadius: 10, backgroundColor: '#FFF0F2', flexDirection: 'row', gap: 10 },
  errorText: { fontSize: 14, lineHeight: 23, color: '#B32642', flexShrink: 1 },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 6 },
});
