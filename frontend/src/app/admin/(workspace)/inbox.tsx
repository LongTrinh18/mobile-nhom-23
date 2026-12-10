import { useCallback, useEffect, useState } from 'react';
import { useRouter, type Href } from 'expo-router';
import { Pressable, TextInput, View } from 'react-native';
import { getAdminSupportInbox } from '../../../api/adminSupportApi';
import { subscribeSupportInbox } from '../../../api/supportApi';
import { AdminButton, AdminHeading, AdminPager, AdminStatus, adminStyles } from '../../../components/admin/AdminUI';
import { AdminSelect } from '../../../components/admin/AdminSelect';
import { Text } from '../../../components/ui/Text';
import { useAdmin } from '../../../features/admin/AdminContext';
import { useAdminQuery } from '../../../features/admin/useAdminQuery';
import { orderDate } from '../../../services/admin-orders';
import { inboxPreview } from '../../../services/support';
import type { SupportInboxScope } from '../../../types/admin-support';

export default function AdminInboxScreen() {
  const router = useRouter(), { branchId, scopeKey } = useAdmin();
  const [status, setStatus] = useState<'open' | 'closed'>('open'), [scope, setScope] = useState<SupportInboxScope>('all');
  const [handler, setHandler] = useState('all'), [draft, setDraft] = useState(''), [search, setSearch] = useState('');
  const [live, setLive] = useState(false), [page, setPage] = useState({ scopeKey, offset: 0 });
  if (page.scopeKey !== scopeKey) setPage({ scopeKey, offset: 0 });
  const offset = page.scopeKey === scopeKey ? page.offset : 0, setOffset = (value: number) => setPage({ scopeKey, offset: value });
  const loader = useCallback(() => getAdminSupportInbox({ branchId, scope, status, handler, search, offset }), [branchId, scope, status, handler, search, offset]);
  const query = useAdminQuery(loader, JSON.stringify(['support-inbox', scope, status, handler, search, offset]));
  const retryInbox = query.retry;
  useEffect(() => {
    let active = true, debounce: ReturnType<typeof setTimeout> | null = null;
    const changed = () => { if (!debounce) debounce = setTimeout(() => { debounce = null; if (active) retryInbox(); }, 250); };
    const stop = subscribeSupportInbox(changed, state => { if (active) { setLive(state === 'SUBSCRIBED'); if (state === 'SUBSCRIBED') changed(); } });
    const timer = setInterval(() => { if (active) retryInbox(); }, 15000);
    return () => { active = false; stop(); clearInterval(timer); if (debounce) clearTimeout(debounce); };
  }, [scopeKey, retryInbox]);
  return <View style={adminStyles.page}>
    <AdminHeading title="Hộp thư nhân viên" description="Hội thoại gắn đơn theo chi nhánh được phép. Hỏi chung dùng chung cho nhân viên có phân công hợp lệ.">
      <AdminButton title="Làm mới hộp thư" disabled={query.loading} onPress={query.retry} />
    </AdminHeading>
    <Text style={adminStyles.description}>{live ? 'Đang cập nhật trực tiếp' : 'Tự cập nhật mỗi 15 giây; có thể làm mới thủ công.'}</Text>
    <View style={[adminStyles.panel, { padding: 20, gap: 14 }]}>
      <View style={adminStyles.row}><TextInput accessibilityLabel="Tìm hội thoại" value={draft} onChangeText={setDraft} maxLength={200}
        placeholder="Tên khách, mã đơn hoặc tin gần nhất" style={[adminStyles.search, { minWidth: 160 }]}
        onSubmitEditing={() => { setSearch(draft.trim()); setOffset(0); }} />
        <AdminButton title="Tìm hội thoại" onPress={() => { setSearch(draft.trim()); setOffset(0); }} /></View>
      <AdminSelect label="Nhóm hội thoại" value={scope} options={[{ value: 'all', label: 'Chi nhánh được chọn và Hỏi chung' }, { value: 'branch', label: 'Chỉ hội thoại chi nhánh' }, { value: 'general', label: 'Chỉ Hỏi chung' }]}
        onChange={value => { setScope((value || 'all') as SupportInboxScope); setOffset(0); }} />
      <AdminSelect label="Trạng thái hội thoại" value={status} options={[{ value: 'open', label: 'Đang mở' }, { value: 'closed', label: 'Đã kết thúc' }]}
        onChange={value => { setStatus(value === 'closed' ? 'closed' : 'open'); setOffset(0); }} />
      <AdminSelect label="Người xử lý" value={handler} options={[{ value: 'all', label: 'Tất cả' }, { value: 'ai', label: 'AI đang xử lý' }, { value: 'staff', label: 'Nhân viên xử lý' }, { value: 'unread', label: 'Có tin chưa đọc' }]}
        onChange={value => { setHandler(value || 'all'); setOffset(0); }} />
    </View>
    <AdminStatus loading={query.loading} error={query.error} retry={query.retry} empty={query.data && !query.data.items.length ? 'Chưa có hội thoại phù hợp.' : undefined} />
    {query.data && <View style={{ gap: 12 }}>
      <Text style={adminStyles.description}>{'Tin chưa đọc trong kết quả lọc: ' + query.data.unread_messages}</Text>
      {query.data.items.map(conversation => <Pressable key={conversation.id} accessibilityRole="button" accessibilityLabel={'Mở hội thoại ' + conversation.customer_name}
        onPress={() => router.push(('/admin/inbox/' + conversation.id) as Href)} style={[adminStyles.panel, { padding: 20, gap: 9 }]}>
        <View style={[adminStyles.row, { justifyContent: 'space-between' }]}><Text style={adminStyles.panelTitle}>{conversation.customer_name}</Text>
          {conversation.staff_unread > 0 && <Text style={{ color: '#B32642', fontWeight: '700' }}>{conversation.staff_unread + ' tin chưa đọc'}</Text>}</View>
        <Text style={adminStyles.cellText}>{conversation.branch_name ? conversation.branch_code + ' · ' + conversation.branch_name : 'Hỏi chung · Dùng chung'}</Text>
        {!!conversation.order_code && <Text style={adminStyles.description}>{'Về đơn: ' + conversation.order_code}</Text>}
        <Text style={adminStyles.cellText} numberOfLines={2}>{inboxPreview(conversation.last_message_preview, conversation.last_sender_role, 'staff')}</Text>
        <Text style={adminStyles.description}>{(conversation.status === 'closed' ? 'Đã kết thúc' : conversation.handled_by === 'ai' ? 'AI đang xử lý' : 'Nhân viên xử lý') + ' · ' + orderDate(conversation.last_message_at)}</Text>
      </Pressable>)}
      <AdminPager total={query.data.total} count={query.data.items.length} offset={offset} loading={query.loading} onChange={setOffset} />
    </View>}
  </View>;
}
