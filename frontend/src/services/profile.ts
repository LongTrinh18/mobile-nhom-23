/**
 * Pure rules for the account screens. They mirror the profiles table (01_schema.sql):
 * height_cm 100–250, weight_kg 30–200, gender male | female | null, and the phone format place_order accepts.
 * Customers may only update these columns (04_rls.sql grants UPDATE on them, not on role / branch_id).
 */
import type { OrderStatus, Profile } from '../api/types';
import { PHONE_PATTERN, normalizePhone } from './checkout';

export type ProfileForm = { fullName: string; phone: string; gender: Profile['gender']; height: string; weight: string };
export type ProfilePatch = Pick<Profile, 'full_name' | 'phone' | 'gender' | 'height_cm' | 'weight_kg'>;
export type ProfileErrors = Partial<Record<keyof ProfileForm, string>>;

export const NAME_MAX = 80;
export const PASSWORD_MIN = 6;   // Supabase Auth default minimum
export const PASSWORD_MAX = 72;  // bcrypt limit

export function profileToForm(profile: Pick<Profile, 'full_name' | 'phone' | 'gender' | 'height_cm' | 'weight_kg'> | null): ProfileForm {
  return {
    fullName: profile?.full_name ?? '', phone: profile?.phone ?? '', gender: profile?.gender ?? null,
    height: profile?.height_cm != null ? String(profile.height_cm) : '', weight: profile?.weight_kg != null ? String(profile.weight_kg) : '',
  };
}

function wholeNumber(raw: string, min: number, max: number, label: string, unit: string): { value: number | null; error?: string } {
  const text = raw.trim();
  if (!text) return { value: null };
  if (!/^\d+$/.test(text)) return { value: null, error: `${label} phải là số nguyên (${unit}).` };
  const value = Number(text);
  if (value < min || value > max) return { value: null, error: `${label} từ ${min} đến ${max} ${unit}.` };
  return { value };
}

/** Validates the form and builds the exact UPDATE payload (empty optional fields become null). */
export function validateProfile(form: ProfileForm): { errors: ProfileErrors; patch: ProfilePatch | null } {
  const errors: ProfileErrors = {};
  const fullName = form.fullName.trim().replace(/\s+/g, ' ');
  if (fullName.length < 2) errors.fullName = 'Vui lòng nhập họ và tên (ít nhất 2 ký tự).';
  else if (fullName.length > NAME_MAX) errors.fullName = `Họ và tên tối đa ${NAME_MAX} ký tự.`;
  const phone = normalizePhone(form.phone.trim());
  if (phone && !PHONE_PATTERN.test(phone)) errors.phone = 'Số điện thoại chưa hợp lệ (ví dụ: 0912345678).';
  const height = wholeNumber(form.height, 100, 250, 'Chiều cao', 'cm');
  if (height.error) errors.height = height.error;
  const weight = wholeNumber(form.weight, 30, 200, 'Cân nặng', 'kg');
  if (weight.error) errors.weight = weight.error;
  if (Object.keys(errors).length) return { errors, patch: null };
  return { errors, patch: { full_name: fullName, phone: phone || null, gender: form.gender, height_cm: height.value, weight_kg: weight.value } };
}

/** True when saving would change something. */
export function profileChanged(profile: ProfilePatch | null, patch: ProfilePatch): boolean {
  if (!profile) return true;
  return (Object.keys(patch) as (keyof ProfilePatch)[]).some(key => (profile[key] ?? null) !== (patch[key] ?? null));
}

export function validatePassword(password: string, confirm: string): { password?: string; confirm?: string } {
  const errors: { password?: string; confirm?: string } = {};
  if (password.length < PASSWORD_MIN) errors.password = `Mật khẩu tối thiểu ${PASSWORD_MIN} ký tự.`;
  else if (password.length > PASSWORD_MAX) errors.password = `Mật khẩu tối đa ${PASSWORD_MAX} ký tự.`;
  if (!errors.password && confirm !== password) errors.confirm = 'Mật khẩu nhập lại không khớp.';
  return errors;
}

/** Missing details that make checkout and size advice better, for the "complete your profile" hint. */
export function missingProfileFields(profile: Pick<Profile, 'phone' | 'height_cm' | 'weight_kg'> | null): string[] {
  if (!profile) return [];
  return [!profile.phone && 'số điện thoại', (!profile.height_cm || !profile.weight_kg) && 'số đo'].filter(Boolean) as string[];
}

export type OrderShortcut = { key: 'pending' | 'preparing' | 'receiving' | 'done'; label: string; filter: 'active' | 'done'; count: number };

/** Order counts for the shortcut row on the account screen. */
export function orderShortcuts(statuses: readonly OrderStatus[]): OrderShortcut[] {
  const count = (...wanted: OrderStatus[]) => statuses.filter(status => wanted.includes(status)).length;
  return [
    { key: 'pending', label: 'Chờ xác nhận', filter: 'active', count: count('pending') },
    { key: 'preparing', label: 'Đang chuẩn bị', filter: 'active', count: count('confirmed') },
    { key: 'receiving', label: 'Chờ nhận / giao', filter: 'active', count: count('ready_for_pickup', 'shipping') },
    { key: 'done', label: 'Hoàn thành', filter: 'done', count: count('completed', 'delivered') },
  ];
}

/** Avatar letter: the initial of the given name, which comes last in Vietnamese ("Nguyễn Văn An" → "A"). */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  return words[words.length - 1].charAt(0).toLocaleUpperCase('vi');
}
