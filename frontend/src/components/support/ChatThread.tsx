import { useEffect, useRef, useState, type ReactNode } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { useSupportThread } from '../../features/support/useSupportThread';
import { productTarget } from '../../navigation/routes';
import { chatTimeline, SUPPORT_MAX_LENGTH, timeLabel, type ChatMessage } from '../../services/support';
import { theme } from '../../theme/theme';
import type { Product } from '../../types/shop';
import { ProductPicture } from '../shop/ProductPicture';
import { ChatOrderCard, ChatProductRow, ChatProductStrip, useOrderBriefs, type OrderBrief } from './ChatCards';
import { fonts, Text } from '../ui/Text';

type Thread = ReturnType<typeof useSupportThread>;
/** Product cards of a message: the list from file 15, else the single product_id. */
const cardIds = (message: ChatMessage) => message.product_ids?.length ? message.product_ids : message.product_id ? [message.product_id] : [];
export type ChatAttachment = { productId?: string; orderId?: string; label: string };
function Bubble({ message, mine, first, last, products, catalog, order, onRetry, onDiscard, onOpenProduct, onOpenOrder }: {
  message: ChatMessage; mine: boolean; first: boolean; last: boolean;
  products: Product[]; catalog?: readonly Product[]; order?: OrderBrief | null; onRetry: () => void; onDiscard: () => void;
  onOpenProduct: (id: string) => void; onOpenOrder?: () => void;
}) {
  const showName = first && !mine && Boolean(message.sender_name);
  // The customer attaches "about this" before asking (cards above); the assistant answers then shows cards (below).
  const cardsBelow = message.sender_role === 'assistant';
  const attachments = <>
    {products.length === 1 && <ChatProductRow product={products[0]} onPress={() => onOpenProduct(products[0].id)} />}
    {products.length > 1 && <ChatProductStrip products={products} onOpen={onOpenProduct} />}
    {!!message.order_id && <ChatOrderCard brief={order} products={catalog} onPress={onOpenOrder} />}
  </>;
  return <View style={[styles.bubbleRow, mine ? styles.rowMine : styles.rowTheirs, first && { marginTop: 8 }]}>
    {!mine && <View style={styles.avatarSlot}>{last && <View style={[styles.avatar, message.sender_role === 'staff' && styles.avatarStaff,
      message.sender_role === 'assistant' && styles.avatarAi]}>
      <Ionicons name={message.sender_role === 'staff' ? 'storefront' : message.sender_role === 'assistant' ? 'sparkles' : 'person'} size={13} color="#fff" />
    </View>}</View>}
    <View style={[styles.bubbleCol, mine && { alignItems: 'flex-end' }]}>
      {showName && <Text style={styles.sender}>{message.sender_name}</Text>}
      {!cardsBelow && attachments}
      <View style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleTheirs,
        mine ? (last ? styles.tailMine : null) : (last ? styles.tailTheirs : null), message.pending === 'failed' && styles.bubbleFailed]}>
        <Text style={[styles.body, mine && styles.bodyMine]} selectable>{message.body}</Text>
      </View>
      {cardsBelow && attachments}
      {last && <View style={styles.metaRow}>
        {message.pending === 'sending' ? <Text style={styles.meta}>Đang gửi…</Text>
          : message.pending === 'failed' ? <>
            <Text style={[styles.meta, { color: theme.colors.danger }]}>Chưa gửi được</Text>
            <Pressable accessibilityRole="button" hitSlop={6} onPress={onRetry}><Text style={styles.metaAction}>Gửi lại</Text></Pressable>
            <Pressable accessibilityRole="button" hitSlop={6} onPress={onDiscard}><Text style={styles.metaAction}>Xóa</Text></Pressable>
          </> : <Text style={styles.meta}>{timeLabel(message.created_at)}</Text>}
      </View>}
    </View>
  </View>;
}

/**
 * Shared chat UI for the customer screen and the staff screen: day separators, grouped bubbles, product / order cards,
 * an optional attachment chip above the composer, quick questions for an empty chat, and a closed-state footer.
 */
export function ChatThread({ thread, viewer, products, intro, attachment, onClearAttachment, quickQuestions, closedFooter, onOpenOrder, bottomInset = 0,
  typing, onSent, autoScroll = true }: {
  autoScroll?: boolean;
  thread: Thread; viewer: 'customer' | 'staff'; intro?: ReactNode;
  /** catalog products, to show product cards in messages (pass the screen's useCatalog data) */
  products?: readonly Product[];
  attachment?: ChatAttachment | null; onClearAttachment?: () => void; quickQuestions?: string[];
  closedFooter?: ReactNode; onOpenOrder?: (orderId: string) => void; bottomInset?: number;
  /** "Trợ lý đang trả lời…" bubble at the end of the list */
  typing?: string | null;
  /** called after a message was saved (the customer screen asks the assistant here) */
  onSent?: () => void;
}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const scroller = useRef<ScrollViewInstance>(null);
  const [draft, setDraft] = useState('');
  useEffect(() => { if (autoScroll) scroller.current?.scrollToEnd({ animated: false }); }, [autoScroll]);
  const { conversation, messages, loading } = thread;
  const items = chatTimeline(messages, viewer);
  const orders = useOrderBriefs(messages.map(m => m.order_id).filter(Boolean) as string[]);
  const productOf = (id: string | null) => id ? products?.find(p => p.id === id) : undefined;
  const attachedProduct = productOf(attachment?.productId ?? null);
  const closed = conversation?.status === 'closed';
  const canSend = Boolean(conversation) && !closed && draft.trim().length > 0;

  async function submit(text = draft) {
    if (!conversation || closed || !text.trim()) return;
    const attach = attachment ? { productId: attachment.productId, orderId: attachment.orderId } : undefined;
    setDraft('');
    const ok = await thread.send(text, attach);
    if (ok && attachment) onClearAttachment?.();
    if (ok) onSent?.();
  }

  return <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 64 : 0}>
    <ScrollView ref={scroller} style={styles.flex} contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled"
      onContentSizeChange={() => { if (autoScroll) scroller.current?.scrollToEnd({ animated: false }); }}>
      {intro}
      {loading ? <ActivityIndicator color={theme.colors.primary} style={{ marginTop: 32 }} />
        : !messages.length && quickQuestions?.length && !closed ? <View style={styles.quick}>
          <Text style={styles.quickTitle}>Bạn có thể hỏi:</Text>
          {quickQuestions.map(q => <Pressable key={q} accessibilityRole="button" onPress={() => { void submit(q); }}
            style={({ pressed }) => [styles.quickChip, pressed && { backgroundColor: theme.colors.primarySoft }]}>
            <Text style={styles.quickText}>{q}</Text>
          </Pressable>)}
        </View>
        : items.map(item => item.type === 'day'
          ? <View key={item.key} style={styles.day}><Text style={styles.dayText}>{item.label}</Text></View>
          : <Bubble key={item.key} message={item.message} mine={item.mine} first={item.first} last={item.last} catalog={products}
              products={cardIds(item.message).map(id => productOf(id)).filter((p): p is Product => Boolean(p))}
              order={item.message.order_id ? orders[item.message.order_id] : undefined}
              onRetry={() => { void thread.retry(item.message); }} onDiscard={() => thread.discard(item.message)}
              onOpenProduct={id => router.push(productTarget(id) as never)}
              onOpenOrder={item.message.order_id && onOpenOrder ? () => onOpenOrder(item.message.order_id!) : undefined} />)}
      {!!typing && <View accessibilityLiveRegion="polite" style={[styles.bubbleRow, styles.rowTheirs, { marginTop: 8 }]}>
        <View style={styles.avatarSlot}><View style={[styles.avatar, styles.avatarAi]}><Ionicons name="sparkles" size={13} color="#fff" /></View></View>
        <View style={[styles.bubble, styles.bubbleTheirs, styles.tailTheirs, styles.typing]}>
          <ActivityIndicator size="small" color={theme.colors.info} />
          <Text style={styles.typingText}>{typing}</Text>
        </View>
      </View>}
    </ScrollView>

    {!!thread.error && <Pressable accessibilityRole="button" onPress={thread.clearError} style={styles.errorBar}>
      <Ionicons name="alert-circle" size={16} color={theme.colors.danger} />
      <Text style={styles.errorText}>{thread.error}</Text>
      <Ionicons name="close" size={16} color={theme.colors.muted} />
    </Pressable>}

    {closed ? <View style={[styles.closed, { paddingBottom: Math.max(insets.bottom, 12) + bottomInset }]}>{closedFooter
      ?? <Text style={styles.closedText}>Cuộc trò chuyện đã kết thúc.</Text>}</View>
      : <View style={[styles.composerWrap, { paddingBottom: Math.max(insets.bottom, 8) + bottomInset }]}>
        {attachment && <View style={styles.attachChip}>
          {attachedProduct ? <ProductPicture product={attachedProduct} style={styles.chipImage} />
            : <Ionicons name="receipt-outline" size={18} color={theme.colors.primary} />}
          <Text style={styles.chipText} numberOfLines={1}>Đính kèm: {attachment.label}</Text>
          {onClearAttachment && <Pressable accessibilityRole="button" accessibilityLabel="Bỏ đính kèm" hitSlop={8} onPress={onClearAttachment}>
            <Ionicons name="close-circle" size={18} color={theme.colors.subtle} />
          </Pressable>}
        </View>}
        <View style={styles.composer}>
          <TextInput accessibilityLabel="Nhập tin nhắn" placeholder={viewer === 'staff' ? 'Trả lời khách…' : 'Nhắn cho cửa hàng…'}
            placeholderTextColor={theme.colors.subtle} value={draft} onChangeText={setDraft} multiline maxLength={SUPPORT_MAX_LENGTH}
            editable={Boolean(conversation)} selectionColor={theme.colors.primary} cursorColor={theme.colors.primary}
            style={styles.input} onSubmitEditing={() => { void submit(); }} blurOnSubmit={false}
            onKeyPress={event => {
              // web: Enter sends, Shift+Enter makes a new line
              const e = event.nativeEvent as unknown as { key: string; shiftKey?: boolean };
              if (Platform.OS === 'web' && e.key === 'Enter' && !e.shiftKey) { (event as unknown as { preventDefault?: () => void }).preventDefault?.(); void submit(); }
            }} />
          <Pressable accessibilityRole="button" accessibilityLabel="Gửi tin nhắn" disabled={!canSend} onPress={() => { void submit(); }}
            style={({ pressed }) => [styles.send, !canSend && styles.sendOff, pressed && { transform: [{ scale: 0.92 }] }]}>
            <Ionicons name="send" size={17} color="#fff" />
          </Pressable>
        </View>
      </View>}
  </KeyboardAvoidingView>;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { paddingHorizontal: 12, paddingTop: 8, paddingBottom: 12 },
  day: { alignSelf: 'center', marginVertical: 10, paddingHorizontal: 10, paddingVertical: 3, borderRadius: 10, backgroundColor: 'rgba(22,24,35,0.06)' },
  dayText: { fontSize: 11, color: theme.colors.muted, fontWeight: '600' },
  bubbleRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 6, marginTop: 2 },
  rowMine: { justifyContent: 'flex-end', paddingLeft: 48 },
  rowTheirs: { justifyContent: 'flex-start', paddingRight: 48 },
  avatarSlot: { width: 26 },
  avatar: { width: 26, height: 26, borderRadius: 13, backgroundColor: theme.colors.muted, alignItems: 'center', justifyContent: 'center' },
  avatarStaff: { backgroundColor: theme.colors.accent },
  avatarAi: { backgroundColor: theme.colors.info },
  typing: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  typingText: { fontSize: 13, color: theme.colors.muted },
  bubbleCol: { flexShrink: 1, gap: 4 },
  sender: { fontSize: 11, color: theme.colors.muted, marginLeft: 4 },
  bubble: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 18 },
  bubbleMine: { backgroundColor: theme.colors.primary, backgroundImage: theme.gradient.brand },
  bubbleTheirs: { backgroundColor: theme.colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.colors.border },
  tailMine: { borderBottomRightRadius: 6 },
  tailTheirs: { borderBottomLeftRadius: 6 },
  bubbleFailed: { opacity: 0.6 },
  body: { fontSize: 14, lineHeight: 20, color: theme.colors.ink },
  bodyMine: { color: '#fff' },
  metaRow: { flexDirection: 'row', gap: 10, paddingHorizontal: 4 },
  meta: { fontSize: 10, color: theme.colors.subtle },
  metaAction: { fontSize: 11, color: theme.colors.primary, fontWeight: '700' },
  quick: { gap: 8, paddingTop: 12 },
  quickTitle: { fontSize: 13, color: theme.colors.muted, marginLeft: 2 },
  quickChip: { alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, backgroundColor: theme.colors.surface,
    borderWidth: 1, borderColor: theme.colors.border },
  quickText: { fontSize: 13, color: theme.colors.ink },
  errorBar: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: theme.colors.dangerSoft },
  errorText: { flex: 1, fontSize: 12, color: theme.colors.danger },
  composerWrap: { paddingHorizontal: 10, paddingTop: 8, gap: 6, backgroundColor: theme.colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.border },
  attachChip: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 10, backgroundColor: theme.colors.primarySoft },
  chipImage: { width: 28, height: 28, borderRadius: 6 },
  chipText: { flex: 1, fontSize: 12, color: theme.colors.text },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  input: { flex: 1, minHeight: 40, maxHeight: 120, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 10, borderRadius: 20,
    backgroundColor: theme.colors.soft, fontSize: 14, fontFamily: fonts.regular, color: theme.colors.ink, outlineStyle: 'none' } as never,
  send: { width: 40, height: 40, borderRadius: 20, backgroundColor: theme.colors.primary, backgroundImage: theme.gradient.brand, alignItems: 'center', justifyContent: 'center' },
  sendOff: { backgroundColor: theme.colors.borderStrong },
  closed: { paddingHorizontal: 12, paddingTop: 12, alignItems: 'center', gap: 8, backgroundColor: theme.colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.border },
  closedText: { fontSize: 13, color: theme.colors.muted },
});
