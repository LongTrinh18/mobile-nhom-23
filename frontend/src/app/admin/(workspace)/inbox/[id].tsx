import { useEffect, useRef, useState } from 'react';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { View } from 'react-native';
import { resumeAssistant } from '../../../../api/supportApi';
import { adminErrorMessage } from '../../../../api/adminWorkspaceApi';
import { AdminButton, AdminHeading, adminStyles } from '../../../../components/admin/AdminUI';
import { ChatThread } from '../../../../components/support/ChatThread';
import { Text } from '../../../../components/ui/Text';
import { useAdmin } from '../../../../features/admin/AdminContext';
import { useAdminSupportThread } from '../../../../features/admin/useAdminSupportThread';
import { useCatalog } from '../../../../features/catalog/useCatalog';
import { confirmAction } from '../../../../lib/feedback';
import { firstParam } from '../../../../navigation/routes';

export default function AdminSupportThreadScreen() {
  const id = firstParam(useLocalSearchParams().id), { scopeKey } = useAdmin();
  return <AdminThread key={scopeKey + ':' + id} id={id} />;
}
function AdminThread({ id }: { id: string }) {
  const router = useRouter(), thread = useAdminSupportThread(id), catalog = useCatalog();
  const { refresh } = useAdmin();
  const [busy, setBusy] = useState(false), [failure, setFailure] = useState(''), [history, setHistory] = useState(false);
  const lock = useRef(false), mounted = useRef(true), conversation = thread.conversation;
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  async function act(kind: 'close' | 'ai') {
    if (lock.current) return;
    lock.current = true; setFailure('');
    try {
      const accepted = await confirmAction(kind === 'close' ? 'Kết thúc hội thoại' : 'Trả hội thoại cho AI',
        kind === 'close' ? 'Khách cần mở cuộc mới để hỏi tiếp. Lịch sử vẫn được giữ.' : 'Trợ lý AI sẽ trả lời các tin tiếp theo. Nhân viên vẫn có thể tiếp quản bằng cách trả lời.',
        kind === 'close' ? 'Kết thúc' : 'Trả cho AI');
      if (!accepted || !mounted.current) return;
      setBusy(true);
      if (kind === 'close') await thread.close(); else await resumeAssistant(id);
      await thread.refresh();
    } catch (error) { if (!mounted.current) return; setFailure(adminErrorMessage(error)); if (/FORBIDDEN|NOT_AUTHENTICATED|CONVERSATION_NOT_FOUND/.test(String(error))) void refresh(); }
    finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  return <View style={adminStyles.page}>
    <AdminHeading title={conversation?.customer_name || 'Hội thoại khách hàng'} description={conversation ? (conversation.branch_name || 'Hỏi chung · Dùng chung') + (conversation.order_code ? ' · Đơn ' + conversation.order_code : '') : 'Dữ liệu theo quyền của tài khoản.'}>
      <AdminButton title="Danh sách hội thoại" onPress={() => router.push('/admin/inbox' as Href)} />
      <AdminButton title="Tải lại hội thoại" onPress={() => { void thread.refresh(); }} />
    </AdminHeading>
    {conversation && <View style={adminStyles.row}>
      <Text style={adminStyles.description}>{conversation.status === 'closed' ? 'Đã kết thúc' : conversation.handled_by === 'ai' ? 'AI đang trả lời; nhắn để tiếp quản.' : 'Nhân viên đang xử lý.'}</Text>
      {conversation.status === 'open' && <>
        {conversation.handled_by === 'staff' && <AdminButton title="Trả cho AI" disabled={busy} onPress={() => { void act('ai'); }} />}
        <AdminButton title="Kết thúc hội thoại" disabled={busy} onPress={() => { void act('close'); }} />
      </>}
      {conversation.order_id && <AdminButton title="Mở đơn liên quan" onPress={() => router.push(('/admin/orders/' + conversation.order_id) as Href)} />}
    </View>}
    {!!failure && <Text accessibilityRole="alert" style={{ color: '#B32642' }}>{failure}</Text>}
    {thread.hasMore && <AdminButton title={thread.loadingOlder ? 'Đang tải tin cũ…' : 'Tải tin nhắn cũ'} disabled={thread.loadingOlder}
      onPress={() => { setHistory(true); void thread.loadOlder(); }} />}
    {history && <AdminButton title="Về tin mới" onPress={() => setHistory(false)} />}
    <View style={[adminStyles.panel, { height: 640, minWidth: 0 }]}>
      <ChatThread thread={thread} viewer="staff" products={catalog.data?.products} autoScroll={!history}
        onOpenOrder={orderId => router.push(('/admin/orders/' + orderId) as Href)} />
    </View>
  </View>;
}
