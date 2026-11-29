/** Đăng ký, đăng nhập, hồ sơ người dùng.  Endpoint: /auth/v1/*, /rest/v1/profiles */
import { loadMyProfile, signOutCurrentDevice } from '../services/auth-service';
import { db } from './client';
import type { Profile } from './types';
import { ApiError, unwrap } from './errors';

export async function signUp(email: string, password: string, fullName: string) {
  const { data, error } = await db().auth.signUp({
    email, password, options: { data: { full_name: fullName } },
  });
  if (error) throw new ApiError('UNKNOWN', error.message, error);
  return data;
}

export async function signIn(email: string, password: string) {
  const { data, error } = await db().auth.signInWithPassword({ email, password });
  if (error) throw new ApiError('UNKNOWN', error.message, error);
  return data;
}

export async function signOut() {
  await signOutCurrentDevice();
}

/** Hồ sơ của người đang đăng nhập (null nếu chưa đăng nhập) */
export async function getMyProfile(): Promise<Profile | null> {
  const { data: { session }, error } = await db().auth.getSession();
  if (error) throw error;
  return session ? loadMyProfile() : null;
}

/** Chỉ sửa được các trường cá nhân; role / branch_id bị database chặn */
export async function updateMyProfile(
  patch: Partial<Pick<Profile, 'full_name' | 'phone' | 'gender' | 'height_cm' | 'weight_kg'>>,
): Promise<Profile> {
  const { data: { user } } = await db().auth.getUser();
  if (!user) throw new ApiError('NOT_AUTHENTICATED', 'Bạn cần đăng nhập');
  return unwrap(await db().from('profiles').update(patch).eq('id', user.id).select().single());
}

/** Đổi mật khẩu cho tài khoản email đang đăng nhập (Supabase Auth). */
export async function changeMyPassword(password: string): Promise<void> {
  const { error } = await db().auth.updateUser({ password });
  if (error) throw new ApiError('UNKNOWN', passwordErrorMessage(error), error);
}

/** Câu báo lỗi tiếng Việt cho các mã lỗi đổi mật khẩu của Supabase Auth. */
export function passwordErrorMessage(error: unknown): string {
  const code = error && typeof error === 'object' && 'code' in error ? String((error as { code: unknown }).code) : '';
  const message = error instanceof Error ? error.message : '';
  if (code === 'same_password' || /different from the old/i.test(message)) return 'Mật khẩu mới phải khác mật khẩu hiện tại.';
  if (code === 'weak_password' || /weak|at least/i.test(message)) return 'Mật khẩu quá yếu. Hãy dùng ít nhất 6 ký tự, kết hợp chữ và số.';
  if (code === 'reauthentication_needed' || /reauthenticat/i.test(message)) return 'Vì bảo mật, vui lòng đăng xuất rồi đăng nhập lại trước khi đổi mật khẩu.';
  if (code === 'session_not_found' || /session/i.test(message)) return 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.';
  if (/network|fetch|timeout/i.test(message)) return 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.';
  return 'Chưa đổi được mật khẩu. Vui lòng thử lại.';
}
