import { useState } from 'react';
import { Stack, useRouter } from 'expo-router';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { changeMyPassword, passwordErrorMessage } from '../../api/authApi';
import { ApiError } from '../../api/errors';
import { DestinationState } from '../../components/navigation/DestinationState';
import { TopToolbar } from '../../components/navigation/TopToolbar';
import { Button } from '../../components/shop/Button';
import { Input } from '../../components/shop/Input';
import { Card, Notice, SectionTitle } from '../../components/ui/primitives';
import { Text } from '../../components/ui/Text';
import { useAuth } from '../../context/AuthContext';
import { notify } from '../../lib/feedback';
import { loginTarget } from '../../navigation/routes';
import { PASSWORD_MAX, PASSWORD_MIN, validatePassword } from '../../services/profile';
import { theme } from '../../theme/theme';

export default function ChangePasswordScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const errors = validatePassword(password, confirm);
  const shown = submitted ? errors : {};
  // Google-only accounts have no password to change here.
  const hasPassword = Boolean(user?.identities?.some(identity => identity.provider === 'email') ?? user?.app_metadata?.provider === 'email');

  async function save() {
    setSubmitted(true);
    if (saving || errors.password || errors.confirm) return;
    setSaving(true); setError(null);
    try {
      await changeMyPassword(password);
      notify('Đã đổi mật khẩu', 'Lần đăng nhập sau hãy dùng mật khẩu mới.');
      router.back();
    } catch (e) { setError(e instanceof ApiError ? e.detail : passwordErrorMessage(e)); }
    finally { setSaving(false); }
  }

  const header = <Stack.Screen options={{ header: () => <TopToolbar backDisabled={saving} /> }} />;
  if (!user) return <View style={styles.page}>{header}
    <DestinationState icon="lock-closed-outline" title="Đăng nhập để đổi mật khẩu" description="Bạn cần đăng nhập trước."
      actionLabel="Đăng nhập" onAction={() => router.push(loginTarget({ pathname: '/account' }) as never)} /></View>;
  if (!hasPassword) return <View style={styles.page}>{header}
    <DestinationState icon="logo-google" title="Tài khoản Google" description="Bạn đăng nhập bằng Google nên không có mật khẩu riêng. Hãy đổi mật khẩu trong tài khoản Google."
      actionLabel="Quay lại" onAction={() => router.back()} /></View>;

  return <KeyboardAvoidingView style={styles.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    {header}
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text accessibilityRole="header" style={styles.title}>Đổi mật khẩu</Text>
      <Card>
        <SectionTitle icon="lock-closed-outline" title="Mật khẩu mới" />
        <Input label="Mật khẩu mới" icon="lock-closed-outline" secureTextEntry autoCapitalize="none" autoComplete="new-password"
          textContentType="newPassword" maxLength={PASSWORD_MAX} value={password} error={shown.password}
          hint={`Tối thiểu ${PASSWORD_MIN} ký tự, nên kết hợp chữ và số.`}
          onChangeText={value => { setPassword(value); setError(null); }} />
        <Input label="Nhập lại mật khẩu mới" icon="lock-closed-outline" secureTextEntry autoCapitalize="none" autoComplete="new-password"
          textContentType="newPassword" maxLength={PASSWORD_MAX} value={confirm} error={shown.confirm} returnKeyType="done"
          onSubmitEditing={() => { void save(); }} onChangeText={value => { setConfirm(value); setError(null); }} />
        <Text style={styles.hint}>Tài khoản: {user.email}</Text>
      </Card>
      {!!error && <Notice tone="danger" title="Chưa đổi được mật khẩu">{error}</Notice>}
      <Button title="Đổi mật khẩu" icon="checkmark" loading={saving} disabled={saving} onPress={() => { void save(); }} />
    </ScrollView>
  </KeyboardAvoidingView>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: theme.colors.background },
  content: { padding: 12, gap: 10, paddingBottom: 32 },
  title: { fontSize: 22, fontWeight: '800', color: theme.colors.ink, paddingHorizontal: 4 },
  hint: { fontSize: 12, color: theme.colors.muted },
});
