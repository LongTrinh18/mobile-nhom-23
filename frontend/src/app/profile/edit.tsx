import { useState } from 'react';
import { Stack, useRouter } from 'expo-router';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { updateMyProfile } from '../../api/authApi';
import { friendlyMessage } from '../../api/errors';
import type { Profile } from '../../api/types';
import { DestinationState } from '../../components/navigation/DestinationState';
import { TopToolbar } from '../../components/navigation/TopToolbar';
import { Button } from '../../components/shop/Button';
import { Input } from '../../components/shop/Input';
import { Card, Chip, Notice, SectionTitle } from '../../components/ui/primitives';
import { Text } from '../../components/ui/Text';
import { useAuth } from '../../context/AuthContext';
import { notify } from '../../lib/feedback';
import { loginTarget } from '../../navigation/routes';
import { NAME_MAX, profileChanged, profileToForm, validateProfile, type ProfileForm } from '../../services/profile';
import { theme } from '../../theme/theme';

const genders: { value: Profile['gender']; label: string }[] = [
  { value: 'male', label: 'Nam' }, { value: 'female', label: 'Nữ' }, { value: null, label: 'Không muốn nói' },
];

export default function EditProfileScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, profile, initializing, profileLoading, refreshProfile } = useAuth();
  // null = untouched: the form follows the profile until the customer edits something
  const [draft, setDraft] = useState<ProfileForm | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const form = draft ?? profileToForm(profile);
  const { errors, patch } = validateProfile(form);
  const shown = submitted ? errors : {};
  const dirty = Boolean(patch && profileChanged(profile, patch));
  const set = (change: Partial<ProfileForm>) => { setDraft({ ...form, ...change }); setSaveError(null); };

  async function save() {
    setSubmitted(true);
    if (!patch || saving) return;
    if (!dirty) { router.back(); return; }
    setSaving(true); setSaveError(null);
    try {
      await updateMyProfile(patch);
      await refreshProfile();
      notify('Đã lưu thông tin');
      router.back();
    } catch (e) { setSaveError(friendlyMessage(e)); }
    finally { setSaving(false); }
  }

  const header = <Stack.Screen options={{ header: () => <TopToolbar backDisabled={saving} /> }} />;
  if (initializing || (user && !profile && profileLoading)) return <View style={[styles.page, styles.center]}>{header}
    <ActivityIndicator color={theme.colors.primary} size="large" /></View>;
  if (!user || !profile) return <View style={styles.page}>{header}
    <DestinationState icon="person-circle-outline" title="Đăng nhập để sửa hồ sơ" description="Thông tin cá nhân được lưu trên tài khoản của bạn."
      actionLabel="Đăng nhập" onAction={() => router.push(loginTarget({ pathname: '/account' }) as never)} /></View>;

  return <KeyboardAvoidingView style={styles.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    {header}
    <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 100 + insets.bottom }]} keyboardShouldPersistTaps="handled">
      <Text accessibilityRole="header" style={styles.title}>Sửa hồ sơ</Text>

      <Card>
        <SectionTitle icon="person-outline" title="Thông tin cá nhân" />
        <Input label="Họ và tên *" icon="person-outline" value={form.fullName} maxLength={NAME_MAX} autoCapitalize="words"
          autoComplete="name" textContentType="name" onChangeText={fullName => set({ fullName })} error={shown.fullName} />
        <Input label="Số điện thoại" icon="call-outline" value={form.phone} keyboardType="phone-pad" maxLength={13}
          autoComplete="tel" textContentType="telephoneNumber" onChangeText={phone => set({ phone })} error={shown.phone}
          hint="Tự điền khi đặt hàng; cửa hàng gọi số này khi hàng sẵn sàng." />
        <Input label="Email" icon="mail-outline" value={user.email ?? ''} editable={false} onChangeText={() => {}} hint="Email đăng nhập không đổi được trong ứng dụng." />
      </Card>

      <Card>
        <SectionTitle icon="body-outline" title="Số đo để gợi ý size" />
        <Text style={styles.hint}>Trợ lý mua sắm dùng các số đo này để gợi ý size vừa với bạn. Có thể bỏ trống.</Text>
        <Text style={styles.label}>Giới tính</Text>
        <View accessibilityRole="radiogroup" style={styles.chips}>
          {genders.map(item => <Chip key={item.label} label={item.label} selected={form.gender === item.value}
            onPress={() => set({ gender: item.value })} />)}
        </View>
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <Input label="Chiều cao (cm)" icon="resize-outline" value={form.height} keyboardType="number-pad" maxLength={3}
              placeholder="170" onChangeText={height => set({ height: height.replace(/\D/g, '') })} error={shown.height} />
          </View>
          <View style={{ flex: 1 }}>
            <Input label="Cân nặng (kg)" icon="barbell-outline" value={form.weight} keyboardType="number-pad" maxLength={3}
              placeholder="60" onChangeText={weight => set({ weight: weight.replace(/\D/g, '') })} error={shown.weight} />
          </View>
        </View>
      </Card>
      {!!saveError && <Notice tone="danger" title="Chưa lưu được">{saveError}</Notice>}
    </ScrollView>
    <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 10) }]}>
      <Button title="Hủy" variant="outline" disabled={saving} onPress={() => router.back()} style={{ flex: 1 }} />
      <Button title={dirty ? 'Lưu thay đổi' : 'Đã lưu'} icon="checkmark" loading={saving} disabled={saving || (submitted && !patch)}
        onPress={() => { void save(); }} style={{ flex: 2 }} />
    </View>
  </KeyboardAvoidingView>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: theme.colors.background },
  center: { alignItems: 'center', justifyContent: 'center' },
  content: { padding: 12, gap: 10 },
  title: { fontSize: 22, fontWeight: '800', color: theme.colors.ink, paddingHorizontal: 4 },
  hint: { fontSize: 12, color: theme.colors.muted, lineHeight: 17 },
  label: { fontSize: 13, fontWeight: '600', color: theme.colors.text },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  row: { flexDirection: 'row', gap: 10 },
  bottomBar: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', gap: 10, paddingHorizontal: 12, paddingTop: 10,
    backgroundColor: theme.colors.surface, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.border },
});
