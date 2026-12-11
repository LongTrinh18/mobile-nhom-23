import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, type Href } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { createStockOperation, searchOperationSkus } from '../../../../api/stockOperationsApi';
import { adminErrorMessage } from '../../../../api/adminWorkspaceApi';
import { AdminButton, AdminHeading, AdminStatus, adminStyles } from '../../../../components/admin/AdminUI';
import { AdminSelect } from '../../../../components/admin/AdminSelect';
import { Input } from '../../../../components/shop/Input';
import { Text } from '../../../../components/ui/Text';
import { useAdmin } from '../../../../features/admin/AdminContext';
import { useAdminQuery } from '../../../../features/admin/useAdminQuery';
import { createOperationIntent } from '../../../../services/stock-operations';
import type { OperationIntent, OperationSku, StockOperationKind } from '../../../../types/stock-operations';

export default function NewStockOperationScreen() {
  const { scopeKey } = useAdmin();
  return <OperationForm key={scopeKey} />;
}
function OperationForm() {
  const { context, branchId, refresh } = useAdmin(), router = useRouter();
  const [branch, setBranch] = useState(branchId || '');
  const [kind, setKind] = useState<StockOperationKind>('issue');
  const [draft, setDraft] = useState(''), [search, setSearch] = useState('');
  const [lines, setLines] = useState<(Omit<OperationSku, 'quantity'> & { quantity: string; current_quantity: number })[]>([]);
  const [reason, setReason] = useState(''), [failure, setFailure] = useState('');
  const [pending, setPending] = useState<OperationIntent | null>(null), [busy, setBusy] = useState(false);
  const lock = useRef(false), mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const loader = useCallback(() => branch ? searchOperationSkus(branch, search) : Promise.resolve([]), [branch, search]);
  const query = useAdminQuery(loader, JSON.stringify(['stock-operation-skus', branch, search]));
  const frozen = busy || Boolean(pending);
  async function save() {
    if (lock.current) return;
    lock.current = true; setFailure('');
    try {
      const intent = pending || createOperationIntent(branch, kind, lines, reason);
      setPending(intent); setBusy(true);
      const result = await createStockOperation(intent);
      if (mounted.current) router.replace(('/admin/stock-operations/' + result.document.id) as Href);
    } catch (error) {
      if (!mounted.current) return;
      const message = String(error);
      setFailure(/INVALID_STOCK_DOCUMENT|REQUEST_CONFLICT|FORBIDDEN|NOT_AUTHENTICATED|UNKNOWN/.test(message)
        ? adminErrorMessage(error) : error instanceof Error ? error.message : adminErrorMessage(error));
      if (/INVALID_STOCK_DOCUMENT/.test(message)) setPending(null);
      if (/FORBIDDEN|NOT_AUTHENTICATED|permission denied/.test(message)) void refresh();
    } finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  return <View style={adminStyles.page}>
    <AdminHeading title="Lập phiếu xuất / điều chỉnh" description="Phiếu bắt buộc có lý do. Tồn chỉ thay đổi khi xác nhận, không giảm vào lượng đang giữ.">
      <AdminButton title="Danh sách phiếu" onPress={() => router.push('/admin/stock-operations' as Href)} />
    </AdminHeading>
    <View style={[adminStyles.panel, { padding: 20, gap: 16 }]}>
      <AdminSelect label="Chi nhánh thao tác" value={branch} disabled={frozen || context?.role === 'manager'}
        options={[{ value: '', label: 'Chọn chi nhánh' }, ...(context?.branches.filter(b => b.is_active) ?? []).map(b => ({ value: b.id, label: b.code + ' · ' + b.name }))]}
        onChange={value => { setBranch(value || ''); setLines([]); setDraft(''); setSearch(''); setFailure(''); }} />
      <AdminSelect label="Loại phiếu" value={kind} disabled={frozen} options={[{ value: 'issue', label: 'Xuất kho' }, { value: 'adjustment', label: 'Điều chỉnh tồn' }]}
        onChange={value => { setKind(value === 'adjustment' ? 'adjustment' : 'issue'); setLines([]); setFailure(''); }} />
      <Input label="Lý do thao tác" value={reason} onChangeText={setReason} multiline maxLength={1000} editable={!frozen} hint="Bắt buộc từ 3 đến 1000 ký tự; lưu cùng phiếu và lịch sử." />
      <Text style={adminStyles.description}>{kind === 'issue' ? 'Nhập số lượng xuất dương. Có thể xuất = Tồn thực tế − Đang giữ.' : 'Nhập số thay đổi có dấu: +5 tăng 5, -3 giảm 3. Đây là mức tăng/giảm, không phải số tồn đếm lại.'}</Text>
    </View>
    {branch && <View style={[adminStyles.panel, { padding: 20, gap: 16 }]}>
      <Text style={adminStyles.panelTitle}>Chọn SKU</Text>
      <Input label="Tìm SKU" value={draft} onChangeText={setDraft} editable={!frozen} maxLength={200}
        hint="Tìm SKU, mã/tên sản phẩm, màu, size; tối đa 30 kết quả. Số tồn là lúc tải, backend kiểm tra lại khi xác nhận." />
      <AdminButton title="Tìm SKU" disabled={frozen} onPress={() => { const value = draft.trim(); if (search === value) query.retry(); else setSearch(value); }} />
      <AdminStatus loading={query.loading} error={query.error} retry={query.retry}
        empty={query.data && !query.data.length ? 'Không có SKU phù hợp.' : undefined} />
      <ScrollView style={{ maxHeight: 360 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 4 }}>{query.data?.map(sku => <View key={sku.variant_id} style={{ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#EDF1F7', gap: 8 }}>
        <Text style={adminStyles.cellText}>{sku.sku + ' · ' + sku.product_name}</Text>
        <Text style={adminStyles.description}>{sku.color_name + ' · Size ' + sku.size + (!sku.sales_enabled ? ' · Ngừng kinh doanh' : '')}</Text>
        <Text style={adminStyles.description}>{'Tồn: ' + sku.quantity + ' · Đang giữ: ' + sku.reserved_quantity + ' · Có thể xuất: ' + sku.available_to_issue}</Text>
        <AdminButton title={lines.some(line => line.variant_id === sku.variant_id) ? 'Đã chọn SKU' : 'Thêm ' + sku.sku}
          disabled={frozen || lines.length >= 100 || lines.some(line => line.variant_id === sku.variant_id)}
          onPress={() => setLines(previous => [...previous, { ...sku, current_quantity: sku.quantity, quantity: '1' }])} />
      </View>)}</ScrollView>
    </View>}
    <View style={[adminStyles.panel, { padding: 20, gap: 16 }]}>
      <Text style={adminStyles.panelTitle}>{'SKU trong phiếu (' + lines.length + ')'}</Text>
      {!lines.length && <Text style={adminStyles.description}>Thêm ít nhất một SKU để lập phiếu.</Text>}
      {lines.map(line => <View key={line.variant_id} style={{ gap: 10, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#EDF1F7' }}>
        <Text style={adminStyles.cellText}>{line.sku + ' · ' + line.product_name}</Text>
        <Text style={adminStyles.description}>{line.color_name + ' · Size ' + line.size}</Text>
        <Text style={adminStyles.description}>{'Tồn lúc chọn: ' + line.current_quantity + ' · Đang giữ: ' + line.reserved_quantity + ' · Có thể giảm: ' + line.available_to_issue}</Text>
        <Input label={'Số lượng ' + line.sku} value={line.quantity} keyboardType={kind === 'issue' ? 'number-pad' : 'default'} maxLength={11} editable={!frozen}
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
