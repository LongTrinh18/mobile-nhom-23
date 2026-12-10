import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, type Href } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { createStockReceipt, searchReceivingSkus } from '../../../../api/stockReceiptsApi';
import { adminErrorMessage } from '../../../../api/adminWorkspaceApi';
import { AdminButton, AdminHeading, AdminStatus, adminStyles } from '../../../../components/admin/AdminUI';
import { AdminSelect } from '../../../../components/admin/AdminSelect';
import { Input } from '../../../../components/shop/Input';
import { Text } from '../../../../components/ui/Text';
import { useAdmin } from '../../../../features/admin/AdminContext';
import { useAdminQuery } from '../../../../features/admin/useAdminQuery';
import { createReceiptIntent } from '../../../../services/stock-receipts';
import type { ReceiptIntent, ReceivingSku } from '../../../../types/stock-receipts';

export default function NewReceiptScreen() {
  const { scopeKey } = useAdmin();
  return <ReceiptForm key={scopeKey} />;
}
function ReceiptForm() {
  const { context, branchId, refresh } = useAdmin(), router = useRouter();
  const [branch, setBranch] = useState(branchId || '');
  const [draft, setDraft] = useState(''), [search, setSearch] = useState('');
  const [lines, setLines] = useState<(ReceivingSku & { quantity: string })[]>([]);
  const [note, setNote] = useState(''), [failure, setFailure] = useState('');
  const [pending, setPending] = useState<ReceiptIntent | null>(null), [busy, setBusy] = useState(false);
  const lock = useRef(false), mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const loader = useCallback(() => branch ? searchReceivingSkus(branch, search) : Promise.resolve([]), [branch, search]);
  const query = useAdminQuery(loader, JSON.stringify(['receiving-skus', branch, search]));
  const frozen = busy || Boolean(pending);
  async function save() {
    if (lock.current) return;
    lock.current = true; setFailure('');
    try {
      const intent = pending || createReceiptIntent(branch, lines, note);
      setPending(intent); setBusy(true);
      const result = await createStockReceipt(intent);
      if (mounted.current) router.replace(('/admin/receipts/' + result.receipt.id) as Href);
    } catch (error) {
      if (!mounted.current) return;
      const message = String(error);
      setFailure(/INVALID_RECEIPT|INVALID_QUANTITY|REQUEST_CONFLICT|FORBIDDEN|NOT_AUTHENTICATED|UNKNOWN/.test(message)
        ? adminErrorMessage(error) : error instanceof Error ? error.message : adminErrorMessage(error));
      if (/INVALID_RECEIPT|INVALID_QUANTITY/.test(message)) setPending(null);
      if (/FORBIDDEN|NOT_AUTHENTICATED|permission denied/.test(message)) void refresh();
    } finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  return <View style={adminStyles.page}>
    <AdminHeading title="Lập phiếu nhập kho" description="Chọn chi nhánh và SKU thực nhận. Lập phiếu chưa làm thay đổi tồn kho.">
      <AdminButton title="Danh sách phiếu" onPress={() => router.push('/admin/receipts' as Href)} />
    </AdminHeading>
    <View style={[adminStyles.panel, { padding: 20, gap: 16 }]}>
      <AdminSelect label="Chi nhánh nhập kho" value={branch} disabled={frozen || context?.role === 'manager'}
        options={[{ value: '', label: 'Chọn chi nhánh' }, ...(context?.branches.filter(b => b.is_active) ?? []).map(b => ({ value: b.id, label: b.code + ' · ' + b.name }))]}
        onChange={value => { setBranch(value || ''); setLines([]); setDraft(''); setSearch(''); setFailure(''); }} />
      <Input label="Ghi chú phiếu" value={note} onChangeText={setNote} multiline maxLength={1000} editable={!frozen} />
    </View>
    {branch && <View style={[adminStyles.panel, { padding: 20, gap: 16 }]}>
      <Text style={adminStyles.panelTitle}>Chọn SKU</Text>
      <Input label="Tìm SKU" value={draft} onChangeText={setDraft} editable={!frozen} maxLength={200}
        hint="Tìm theo SKU, mã hoặc tên sản phẩm, màu, size. Hiển thị tối đa 30 kết quả mỗi lần tìm." />
      <AdminButton title="Tìm SKU" disabled={frozen} onPress={() => setSearch(draft.trim())} />
      <AdminStatus loading={query.loading} error={query.error} retry={query.retry}
        empty={query.data && !query.data.length ? 'Không có SKU đang kinh doanh phù hợp.' : undefined} />
      <ScrollView style={{ maxHeight: 360 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 4 }}>{query.data?.map(sku => <View key={sku.variant_id} style={{ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#EDF1F7', gap: 8 }}>
        <Text style={adminStyles.cellText}>{sku.sku + ' · ' + sku.product_name}</Text>
        <Text style={adminStyles.description}>{sku.color_name + ' · Size ' + sku.size}</Text>
        <AdminButton title={lines.some(line => line.variant_id === sku.variant_id) ? 'Đã chọn SKU' : 'Thêm ' + sku.sku}
          disabled={frozen || lines.length >= 100 || lines.some(line => line.variant_id === sku.variant_id)}
          onPress={() => setLines(previous => [...previous, { ...sku, quantity: '1' }])} />
      </View>)}</ScrollView>
    </View>}
    <View style={[adminStyles.panel, { padding: 20, gap: 16 }]}>
      <Text style={adminStyles.panelTitle}>{'SKU trong phiếu (' + lines.length + ')'}</Text>
      {!lines.length && <Text style={adminStyles.description}>Thêm ít nhất một SKU để lập phiếu.</Text>}
      {lines.map(line => <View key={line.variant_id} style={{ gap: 10, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#EDF1F7' }}>
        <Text style={adminStyles.cellText}>{line.sku + ' · ' + line.product_name}</Text>
        <Text style={adminStyles.description}>{line.color_name + ' · Size ' + line.size}</Text>
        <Input label={'Số lượng ' + line.sku} value={line.quantity} keyboardType="number-pad" maxLength={10} editable={!frozen}
          onChangeText={value => setLines(previous => previous.map(item => item.variant_id === line.variant_id ? { ...item, quantity: value } : item))} />
        <AdminButton title={'Gỡ ' + line.sku} disabled={frozen} onPress={() => setLines(previous => previous.filter(item => item.variant_id !== line.variant_id))} />
      </View>)}
      {!!failure && <Text accessibilityRole="alert" style={{ color: '#B32642' }}>{failure}</Text>}
      {pending && !busy && <Text style={adminStyles.description}>Chưa xác định được kết quả lập phiếu. Thử lại cùng nội dung để tránh tạo phiếu trùng, hoặc mở danh sách để kiểm tra.</Text>}
      <AdminButton primary title={busy ? 'Đang lập phiếu…' : pending ? 'Thử lại lập phiếu' : 'Lưu phiếu chờ xác nhận'}
        disabled={busy || !branch || !lines.length} onPress={() => { void save(); }} />
    </View>
  </View>;
}
