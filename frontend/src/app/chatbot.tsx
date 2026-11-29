import { useEffect, useState } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { friendlyMessage } from '../api/errors';
import { askAssistant, handoffToStaff, openSupportConversation, resumeAssistant } from '../api/supportApi';
import { DestinationState } from '../components/navigation/DestinationState';
import { TitleHeader } from '../components/navigation/TitleHeader';
import { Button } from '../components/shop/Button';
import { ChatThread, type ChatAttachment } from '../components/support/ChatThread';
import { Text } from '../components/ui/Text';
import { useAuth } from '../context/AuthContext';
import { useCatalog } from '../features/catalog/useCatalog';
import { useSupportThread } from '../features/support/useSupportThread';
import { notify } from '../lib/feedback';
import { hasSupabaseConfig } from '../lib/supabase';
import { firstParam, loginTarget } from '../navigation/routes';
import { QUICK_QUESTIONS } from '../services/support';
import { theme } from '../theme/theme';
import type { Product } from '../types/shop';

/** Customer chat with store staff. ?productId= / ?orderId= attach what the customer is asking about. */
export default function ChatScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const productId = firstParam(params.productId);
  const orderId = firstParam(params.orderId);
  const { user, initializing } = useAuth();
  const catalog = useCatalog();
  const [opened, setOpened] = useState<{ owner: string; id: string; error: null } | { owner: string; id: null; error: string } | null>(null);
  const [round, setRound] = useState(0);

  useEffect(() => {
    const owner = user?.id;
    if (!owner || !hasSupabaseConfig) return;
    let active = true;
    openSupportConversation(orderId || undefined)
      .then(conv => { if (active) setOpened({ owner, id: conv.id, error: null }); })
      .catch(e => { if (active) setOpened({ owner, id: null, error: friendlyMessage(e) }); });
    return () => { active = false; };
  }, [user?.id, orderId, round]);

  const header = <Stack.Screen options={{ header: () => <TitleHeader title="Chat với cửa hàng"
    subtitle="Nhân viên trả lời trong giờ mở cửa" icon={<View style={styles.headerIcon}><Ionicons name="storefront" size={18} color="#fff" /></View>} /> }} />;

  if (!hasSupabaseConfig) return <View style={styles.page}>{header}
    <DestinationState icon="chatbubbles-outline" title="Chưa kết nối máy chủ" description="Chat với cửa hàng cần kết nối Supabase." /></View>;
  if (initializing) return <View style={[styles.page, styles.center]}>{header}<ActivityIndicator color={theme.colors.primary} /></View>;
  if (!user) return <View style={styles.page}>{header}
    <DestinationState icon="chatbubbles-outline" title="Đăng nhập để chat với cửa hàng"
      description="Hỏi size, tồn kho hoặc tình trạng đơn hàng — nhân viên cửa hàng sẽ trả lời bạn."
      actionLabel="Đăng nhập" onAction={() => router.push(loginTarget({ pathname: '/chatbot', params: {
        ...(productId ? { productId } : {}), ...(orderId ? { orderId } : {}) } }) as never)} /></View>;

  const current = opened?.owner === user.id ? opened : null;
  if (current?.error) return <View style={styles.page}>{header}
    <DestinationState icon="cloud-offline-outline" title="Chưa mở được cuộc trò chuyện" description={current.error}
      actionLabel="Thử lại" onAction={() => { setOpened(null); setRound(n => n + 1); }} /></View>;
  if (!current?.id) return <View style={[styles.page, styles.center]}>{header}<ActivityIndicator color={theme.colors.primary} /></View>;

  // the thread renders its own header: it knows whether the assistant or staff is answering
  return <View style={styles.page}>
    <CustomerThread key={current.id} conversationId={current.id} products={catalog.data?.products}
      initialAttachment={productId ? { productId, label: catalog.data?.products.find(p => p.id === productId)?.name ?? 'Sản phẩm đang xem' }
        : orderId ? { orderId, label: 'Đơn hàng bạn đang hỏi' } : null}
      onRestart={() => { setOpened(null); setRound(n => n + 1); }}
      onOpenOrder={orderId => router.navigate({ pathname: '/orders', params: { orderId } })} />
  </View>;
}

function CustomerThread({ conversationId, products, initialAttachment, onRestart, onOpenOrder }: {
  conversationId: string; products?: readonly Product[]; initialAttachment: ChatAttachment | null;
  onRestart: () => void; onOpenOrder: (orderId: string) => void;
}) {
  const thread = useSupportThread(conversationId, 'customer');
  const [attachment, setAttachment] = useState<ChatAttachment | null>(initialAttachment);
  const [thinking, setThinking] = useState(false);
  const [handingOff, setHandingOff] = useState(false);
  const conv = thread.conversation;
  // handled_by only exists after migration 13; without it the chat goes to staff as before
  const aiActive = conv?.status === 'open' && conv.handled_by === 'ai';
  // product name may arrive after the catalog loads
  const shown = attachment?.productId ? { ...attachment, label: products?.find(p => p.id === attachment.productId)?.name ?? attachment.label } : attachment;

  /** After each customer message: the assistant answers (its reply arrives via Realtime). Any failure → staff take over. */
  async function ask() {
    if (!aiActive) return;
    setThinking(true);
    try { await askAssistant(conversationId); }
    catch (e) {
      // dev builds: the real reason (HTTP status + body) in the browser console / Metro terminal
      if (__DEV__) console.warn('[assistant] call failed →', e instanceof Error ? e.message : e);
      await handoffToStaff(conversationId, 'ai_error').catch(() => undefined);
    }
    finally { setThinking(false); void thread.refresh(); }
  }
  async function backToAssistant() {
    setHandingOff(true);
    try { await resumeAssistant(conversationId); }
    catch (e) { notify('Chưa bật lại được Trợ lý AI', friendlyMessage(e) + (__DEV__ ? '\n(Kiểm tra đã chạy migration 14_resume_ai.sql chưa.)' : '')); }
    finally { setHandingOff(false); void thread.refresh(); }
  }
  async function meetStaff() {
    setHandingOff(true);
    try { await handoffToStaff(conversationId, 'customer_request'); }
    catch (e) { notify('Chưa chuyển được cho nhân viên', friendlyMessage(e)); }
    finally { setHandingOff(false); void thread.refresh(); }
  }

  return <>
    <Stack.Screen options={{ header: () => <TitleHeader title="Chat với cửa hàng"
      subtitle={aiActive ? 'Trợ lý AI trả lời ngay · nhân viên hỗ trợ khi cần' : 'Nhân viên cửa hàng trả lời trong giờ mở cửa'}
      icon={<View style={[styles.headerIcon, aiActive && { backgroundColor: theme.colors.info }]}>
        <Ionicons name={aiActive ? 'sparkles' : 'storefront'} size={18} color="#fff" /></View>}
      right={aiActive ? <Pressable accessibilityRole="button" accessibilityLabel="Gặp nhân viên cửa hàng" disabled={handingOff || thinking}
        onPress={() => { void meetStaff(); }} style={({ pressed }) => [styles.staffButton, (pressed || handingOff) && { opacity: 0.6 }]}>
        <Ionicons name="person-outline" size={14} color={theme.colors.primary} />
        <Text style={styles.staffText}>Gặp nhân viên</Text>
      </Pressable> : conv?.status === 'open' && conv.handled_by === 'staff' ? <Pressable accessibilityRole="button"
        accessibilityLabel="Hỏi Trợ lý AI" disabled={handingOff} onPress={() => { void backToAssistant(); }}
        style={({ pressed }) => [styles.staffButton, styles.aiButton, (pressed || handingOff) && { opacity: 0.6 }]}>
        <Ionicons name="sparkles" size={14} color={theme.colors.info} />
        <Text style={[styles.staffText, { color: theme.colors.info }]}>Hỏi Trợ lý AI</Text>
      </Pressable> : undefined} /> }} />
    <ChatThread thread={thread} viewer="customer" products={products} attachment={shown} onClearAttachment={() => setAttachment(null)}
    quickQuestions={QUICK_QUESTIONS} onOpenOrder={onOpenOrder} onSent={() => { void ask(); }}
    typing={thinking ? 'Trợ lý đang trả lời…' : null}
    intro={<View style={[styles.intro, aiActive && { backgroundColor: theme.colors.infoSoft }]}>
      <Ionicons name={aiActive ? 'sparkles-outline' : 'shield-checkmark-outline'} size={16} color={aiActive ? theme.colors.info : theme.colors.success} />
      <Text style={styles.introText}>{aiActive
        ? 'Trợ lý AI trả lời ngay về size, tồn kho, đơn hàng và chính sách. Cần người thật? Bấm "Gặp nhân viên".'
        : `Tin nhắn được gửi tới nhân viên cửa hàng${conv?.order_id ? ' phụ trách đơn của bạn' : ''}. Bạn sẽ nhận thông báo khi cửa hàng trả lời.`}</Text>
    </View>}
    closedFooter={<>
      <Text style={styles.closedText}>Cuộc trò chuyện đã kết thúc. Cần hỗ trợ thêm?</Text>
      <Button title="Bắt đầu cuộc trò chuyện mới" icon="chatbubbles-outline" size="sm" onPress={onRestart} />
    </>} />
  </>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: theme.colors.background },
  center: { alignItems: 'center', justifyContent: 'center' },
  headerIcon: { width: 34, height: 34, borderRadius: 17, backgroundColor: theme.colors.primary, backgroundImage: theme.gradient.brand, alignItems: 'center', justifyContent: 'center' },
  intro: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', padding: 10, marginTop: 4, marginBottom: 4, borderRadius: 12, backgroundColor: theme.colors.successSoft },
  introText: { flex: 1, fontSize: 12, lineHeight: 17, color: theme.colors.text },
  closedText: { fontSize: 13, color: theme.colors.muted },
  staffButton: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, height: 32, borderRadius: 16,
    borderWidth: 1, borderColor: theme.colors.primary },
  staffText: { fontSize: 12, fontWeight: '700', color: theme.colors.primary },
  aiButton: { borderColor: theme.colors.info },
});
