import Ionicons from '@expo/vector-icons/Ionicons';
import { Stack, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { DestinationState } from '../../../components/navigation/DestinationState';
import { TitleHeader } from '../../../components/navigation/TitleHeader';
import { ChatThread } from '../../../components/support/ChatThread';
import { Text } from '../../../components/ui/Text';
import { useAuth } from '../../../context/AuthContext';
import { useCatalog } from '../../../features/catalog/useCatalog';
import { useSupportThread } from '../../../features/support/useSupportThread';
import { resumeAssistant } from '../../../api/supportApi';
import { confirmAction, notify } from '../../../lib/feedback';
import { firstParam } from '../../../navigation/routes';
import { theme } from '../../../theme/theme';

/** Staff reply screen for one conversation. */
export default function StaffChatScreen() {
  const id = firstParam(useLocalSearchParams().id);
  const { profile, initializing } = useAuth();
  const isStaff = profile?.role === 'manager' || profile?.role === 'admin';
  if (initializing) return <View style={[styles.page, styles.center]}><ActivityIndicator color={theme.colors.primary} /></View>;
  if (!isStaff || !id) return <View style={styles.page}>
    <Stack.Screen options={{ header: () => <TitleHeader title="Trò chuyện" /> }} />
    <DestinationState icon="lock-closed-outline" title="Chỉ dành cho nhân viên" description="Đăng nhập bằng tài khoản quản lý cửa hàng hoặc quản trị viên." />
  </View>;
  return <StaffThread key={id} id={id} />;
}

function StaffThread({ id }: { id: string }) {
  const thread = useSupportThread(id, 'staff');
  const catalog = useCatalog();
  const conv = thread.conversation;
  const branch = conv?.branch_id ? catalog.data?.branches.find(b => b.id === conv.branch_id)?.name ?? 'Chi nhánh' : 'Hỏi chung';
  async function handBack() {
    if (await confirmAction('Trả cho Trợ lý AI', 'Trợ lý AI sẽ trả lời các tin tiếp theo của khách. Khách vẫn có thể bấm "Gặp nhân viên".', 'Trả cho AI')) {
      try { await resumeAssistant(id); }
      catch (e) { notify('Chưa trả được cho AI', e instanceof Error ? e.message : 'Vui lòng thử lại.'); }
      finally { void thread.refresh(); }
    }
  }
  async function close() {
    if (await confirmAction('Kết thúc cuộc trò chuyện', 'Khách sẽ cần bắt đầu cuộc mới nếu muốn hỏi thêm.', 'Kết thúc')) void thread.close();
  }
  return <View style={styles.page}>
    <Stack.Screen options={{ header: () => <TitleHeader title={conv?.customer_name ?? 'Khách hàng'}
      subtitle={(conv?.status === 'closed' ? 'Đã kết thúc · ' : thread.live ? 'Trực tiếp · ' : '') + branch} online={conv?.status === 'open' && thread.live}
      right={conv?.status === 'open' ? <View style={styles.actions}>
        {conv.handled_by === 'staff' && <Pressable accessibilityRole="button" accessibilityLabel="Trả cuộc trò chuyện cho Trợ lý AI" onPress={() => { void handBack(); }}
          style={({ pressed }) => [styles.closeButton, styles.aiButton, pressed && { opacity: 0.6 }]}>
          <Ionicons name="sparkles" size={14} color={theme.colors.info} />
          <Text style={[styles.closeText, { color: theme.colors.info }]}>Trả cho AI</Text>
        </Pressable>}
        <Pressable accessibilityRole="button" accessibilityLabel="Kết thúc cuộc trò chuyện" onPress={() => { void close(); }}
          style={({ pressed }) => [styles.closeButton, pressed && { opacity: 0.6 }]}>
          <Ionicons name="checkmark-done" size={16} color={theme.colors.success} />
          <Text style={styles.closeText}>Kết thúc</Text>
        </Pressable>
      </View> : undefined} /> }} />
    <ChatThread thread={thread} viewer="staff" products={catalog.data?.products}
      intro={conv ? <View style={styles.intro}>
        <Ionicons name="information-circle-outline" size={16} color={theme.colors.info} />
        <Text style={styles.introText}>
          {conv.order_id ? 'Khách hỏi về một đơn hàng của ' + branch + '. ' : 'Câu hỏi chung, mọi cửa hàng đều thấy. '}
          {conv.handled_by === 'ai' && conv.status === 'open' ? 'Trợ lý AI đang trả lời khách; nếu bạn nhắn, bạn sẽ tiếp quản cuộc trò chuyện. ' : ''}
          Khách nhận thông báo mỗi khi bạn trả lời.
        </Text>
      </View> : undefined} />
  </View>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: theme.colors.background },
  center: { alignItems: 'center', justifyContent: 'center' },
  closeButton: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, height: 32, borderRadius: 16, backgroundColor: theme.colors.successSoft },
  closeText: { fontSize: 12, fontWeight: '700', color: theme.colors.success },
  aiButton: { backgroundColor: theme.colors.infoSoft },
  actions: { flexDirection: 'row', gap: 6 },
  intro: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', padding: 10, marginTop: 4, marginBottom: 4, borderRadius: 12, backgroundColor: theme.colors.infoSoft },
  introText: { flex: 1, fontSize: 12, lineHeight: 17, color: theme.colors.text },
});
