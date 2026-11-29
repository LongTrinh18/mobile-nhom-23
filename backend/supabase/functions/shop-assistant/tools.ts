/**
 * Tools the assistant may call. All reads use the CUSTOMER's client (their JWT), so database RLS still applies:
 * the model can never read another customer's orders, whatever it is told.
 * Results are short and contain no phone numbers / addresses of the customer.
 */
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import type { ToolCall, ToolSpec } from './providers/types.ts';

export type ToolContext = {
  db: SupabaseClient;                       // customer's client (RLS)
  profile: { height_cm: number | null; weight_kg: number | null; gender: string | null } | null;
  /** product cards (image, price, link) shown with the reply — up to 3 */
  showProducts: (productIds: string[]) => void;
  /** order card (code, status, link to the order) shown with the reply */
  showOrder: (orderId: string) => void;
  /** request a handoff to staff after this reply */
  handoff: (reason: string) => void;
  /** every product a tool returned (id + name), so products named in the answer get their card even if
   *  the model forgot show_products */
  seeProducts?: (products: { id: string; name: string }[]) => void;
};

const obj = (properties: Record<string, unknown>, required: string[] = []) =>
  ({ type: 'object', properties, required, additionalProperties: false });

export const TOOLS: ToolSpec[] = [
  { name: 'search_products', description: 'Tìm sản phẩm đang bán theo từ khóa (tên, loại áo/quần, màu), nhóm khách và giá tối đa. Trả về tối đa 5 sản phẩm.',
    parameters: obj({
      query: { type: 'string', description: 'Từ khóa, ví dụ "áo thun", "quần jean", "áo khoác".' },
      audience: { type: 'string', enum: ['men', 'women', 'kids', 'baby', 'unisex'], description: 'Nhóm khách nếu khách nói rõ.' },
      max_price: { type: 'integer', description: 'Giá tối đa (VND).' },
    }) },
  { name: 'get_product', description: 'Chi tiết một sản phẩm: mô tả, chất liệu, giá, các màu và size đang bán, điểm đánh giá.',
    parameters: obj({ product_id: { type: 'string' } }, ['product_id']) },
  { name: 'check_stock', description: 'Số lượng còn bán của một sản phẩm ở từng cửa hàng, lọc theo màu và/hoặc size nếu có.',
    parameters: obj({ product_id: { type: 'string' }, color: { type: 'string', description: 'Tên màu, ví dụ "Đen".' },
      size: { type: 'string', description: 'Ví dụ "M", "L", "30".' } }, ['product_id']) },
  { name: 'recommend_size', description: 'Gợi ý size theo BẢNG SIZE của cửa hàng từ chiều cao (cm) và cân nặng (kg). Nếu không truyền, dùng số đo trong hồ sơ khách. BẮT BUỘC dùng tool này khi tư vấn size.',
    parameters: obj({ product_id: { type: 'string' }, height_cm: { type: 'integer' }, weight_kg: { type: 'integer' } }, ['product_id']) },
  { name: 'get_order_status', description: 'Trạng thái đơn hàng CỦA KHÁCH ĐANG CHAT. Không truyền mã thì lấy đơn mới nhất. Thẻ đơn hàng (bấm để xem chi tiết) tự hiện kèm câu trả lời.',
    parameters: obj({ order_code: { type: 'string', description: 'Ví dụ "DH20261116-0004".' } }) },
  { name: 'get_policy', description: 'Chính sách cửa hàng.',
    parameters: obj({ topic: { type: 'string', enum: ['return', 'payment', 'pickup', 'cancel', 'size'] } }, ['topic']) },
  { name: 'get_store_info', description: 'Danh sách cửa hàng: tên, địa chỉ, giờ mở cửa.', parameters: obj({}) },
  { name: 'get_frequently_bought_with', description: 'Sản phẩm thường được mua cùng một sản phẩm (để gợi ý phối đồ).',
    parameters: obj({ product_id: { type: 'string' } }, ['product_id']) },
  { name: 'show_products', description: 'Hiện thẻ sản phẩm (ảnh, tên, giá, bấm vào để mở trang sản phẩm) kèm câu trả lời. Dùng MỖI KHI giới thiệu hoặc gợi ý sản phẩm cụ thể; tối đa 3 sản phẩm, theo thứ tự nên xem.',
    parameters: obj({ product_ids: { type: 'array', items: { type: 'string' }, maxItems: 3, description: 'id lấy từ search_products / get_product.' } }, ['product_ids']) },
  { name: 'handoff_to_staff', description: 'Chuyển cuộc trò chuyện cho nhân viên cửa hàng: khi khách khiếu nại, cần đổi trả/hoàn tiền cụ thể, muốn gặp người thật, hoặc bạn không trả lời được bằng các tool.',
    parameters: obj({ reason: { type: 'string', description: 'Lý do ngắn.' } }, ['reason']) },
];

const strip = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const int = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : null);
const price = (p: { base_price: number; sale_price: number | null }) => p.sale_price ?? p.base_price;

async function variantsOf(db: SupabaseClient, productId: string) {
  const { data } = await db.from('product_variants').select('id, size, color_name, color_code').eq('product_id', productId).eq('is_active', true);
  return data ?? [];
}

async function run(call: ToolCall, ctx: ToolContext): Promise<unknown> {
  const { db } = ctx;
  const a = call.args;
  switch (call.name) {
    case 'search_products': {
      const { data: products } = await db.from('products')
        .select('id, name, description, base_price, sale_price, customer_group, category:categories(name, gender)').eq('is_active', true).limit(200);
      const words = strip(str(a.query)).split(/\s+/).filter(Boolean);
      const maxPrice = int(a.max_price);
      const audience = str(a.audience);
      const hits = (products ?? []).filter(p => {
        const hay = strip(`${p.name} ${p.description ?? ''} ${(p.category as { name?: string } | null)?.name ?? ''}`);
        return words.every(w => hay.includes(w))
          && (!maxPrice || price(p) <= maxPrice)
          && (!audience || p.customer_group === audience || p.customer_group === 'unisex' || (p.category as { gender?: string } | null)?.gender === audience);
      }).slice(0, 5);
      ctx.seeProducts?.(hits);
      return { count: hits.length, products: await Promise.all(hits.map(async p => {
        const variants = await variantsOf(db, p.id);
        return { id: p.id, name: p.name, price_vnd: price(p), original_price_vnd: p.sale_price ? p.base_price : undefined,
          colors: [...new Set(variants.map(v => v.color_name))], sizes: [...new Set(variants.map(v => v.size))] };
      })) };
    }
    case 'get_product': {
      const id = str(a.product_id);
      const { data: p } = await db.from('products')
        .select('id, name, description, material, fit, base_price, sale_price, category:categories(name)').eq('id', id).eq('is_active', true).maybeSingle();
      if (!p) return { error: 'Không tìm thấy sản phẩm đang bán với id này.' };
      ctx.seeProducts?.([p]);
      const variants = await variantsOf(db, id);
      const { data: rating } = await db.from('product_rating_summary').select('rating_avg, review_count').eq('product_id', id).maybeSingle();
      return { id: p.id, name: p.name, category: (p.category as { name?: string } | null)?.name, description: p.description, material: p.material, fit: p.fit,
        price_vnd: price(p), original_price_vnd: p.sale_price ? p.base_price : undefined,
        colors: [...new Set(variants.map(v => v.color_name))], sizes: [...new Set(variants.map(v => v.size))],
        rating: rating ? { average: Number(rating.rating_avg), reviews: rating.review_count } : null };
    }
    case 'check_stock': {
      const id = str(a.product_id);
      const color = strip(str(a.color)), size = str(a.size).toUpperCase();
      const variants = (await variantsOf(db, id)).filter(v => (!color || strip(v.color_name).includes(color)) && (!size || v.size.toUpperCase() === size));
      if (!variants.length) return { error: 'Không có phân loại màu/size này.' };
      const [{ data: stock }, { data: branches }] = await Promise.all([
        db.from('inventory').select('variant_id, branch_id, quantity, reserved_quantity').in('variant_id', variants.map(v => v.id)),
        db.from('branches').select('id, name').eq('is_active', true),
      ]);
      return { variants: variants.map(v => ({ color: v.color_name, size: v.size,
        stores: (branches ?? []).map(b => {
          const row = (stock ?? []).find(s => s.variant_id === v.id && s.branch_id === b.id);
          return { store: b.name, available: Math.max(0, (row?.quantity ?? 0) - (row?.reserved_quantity ?? 0)) };
        }) })) };
    }
    case 'recommend_size': {
      const id = str(a.product_id);
      const height = int(a.height_cm) ?? ctx.profile?.height_cm ?? null;
      const weight = int(a.weight_kg) ?? ctx.profile?.weight_kg ?? null;
      if (!height || !weight) return { need: 'Cần chiều cao (cm) và cân nặng (kg) của khách. Hãy hỏi khách.' };
      const { data: p } = await db.from('products').select('category_id').eq('id', id).maybeSingle();
      if (!p) return { error: 'Không tìm thấy sản phẩm.' };
      const { data: rows } = await db.from('size_charts').select('size, product_id, height_min_cm, height_max_cm, weight_min_kg, weight_max_kg')
        .eq('category_id', p.category_id);
      const own = (rows ?? []).filter(r => r.product_id === id);
      const chart = own.length ? own : (rows ?? []).filter(r => r.product_id === null);
      if (!chart.length) return { error: 'Sản phẩm này chưa có bảng size. Đề nghị khách xem trực tiếp ở cửa hàng hoặc chuyển nhân viên.' };
      const score = (r: typeof chart[number]) => Math.max(0, r.height_min_cm - height, height - r.height_max_cm) / 5
        + Math.max(0, r.weight_min_kg - weight, weight - r.weight_max_kg) / 3;
      const ranked = [...chart].sort((x, y) => score(x) - score(y));
      const best = ranked[0];
      const sizesSold = new Set((await variantsOf(db, id)).map(v => v.size));
      return { height_cm: height, weight_kg: weight, from_profile: !int(a.height_cm) || !int(a.weight_kg),
        recommended_size: best.size, exact_match: score(best) === 0, available_in_this_product: sizesSold.has(best.size),
        alternative: ranked[1] && score(ranked[1]) - score(best) < 1 ? ranked[1].size : undefined,
        chart: chart.map(r => ({ size: r.size, height: `${r.height_min_cm}-${r.height_max_cm} cm`, weight: `${r.weight_min_kg}-${r.weight_max_kg} kg` })) };
    }
    case 'get_order_status': {
      const code = str(a.order_code).toUpperCase();
      let query = db.from('orders').select('id, order_code, status, fulfillment_type, total_amount, created_at, pickup_deadline, branch:branches(name)')
        .order('created_at', { ascending: false }).limit(1);
      if (code) query = query.eq('order_code', code);
      const { data } = await query;
      const o = data?.[0];
      if (!o) return { error: code ? 'Không tìm thấy đơn này trong tài khoản của khách.' : 'Khách chưa có đơn hàng nào.' };
      ctx.showOrder(o.id);   // the customer gets a tappable order card with the reply
      return { order_card_shown: true, order_code: o.order_code, status: o.status, fulfillment: o.fulfillment_type, total_vnd: o.total_amount,
        store: (o.branch as { name?: string } | null)?.name, ordered_at: o.created_at, pickup_deadline: o.pickup_deadline };
    }
    case 'get_policy': {
      const { data } = await db.from('store_policies').select('title, content').eq('topic', str(a.topic));
      return data?.length ? { policies: data } : { error: 'Chưa có chính sách cho chủ đề này.' };
    }
    case 'get_store_info': {
      const { data } = await db.from('branches').select('name, address, open_time, close_time').eq('is_active', true).order('name');
      return { stores: data ?? [] };
    }
    case 'get_frequently_bought_with': {
      const id = str(a.product_id);
      const { data: rules } = await db.from('association_rules').select('consequent_ids, confidence, lift')
        .contains('antecedent_ids', [id]).order('lift', { ascending: false }).limit(5);
      const ids = [...new Set((rules ?? []).flatMap(r => r.consequent_ids as string[]))].filter(x => x !== id).slice(0, 3);
      if (ids.length) {
        const { data } = await db.from('products').select('id, name, base_price, sale_price').in('id', ids).eq('is_active', true);
        ctx.seeProducts?.(data ?? []);
        return { source: 'apriori', products: (data ?? []).map(p => ({ id: p.id, name: p.name, price_vnd: price(p) })) };
      }
      // no rules yet (few orders): other products of a different category as a simple outfit suggestion
      const { data: me } = await db.from('products').select('category_id').eq('id', id).maybeSingle();
      const { data } = await db.from('products').select('id, name, base_price, sale_price, category_id').eq('is_active', true).neq('id', id).limit(20);
      const others = (data ?? []).filter(p => p.category_id !== me?.category_id).slice(0, 3);
      ctx.seeProducts?.(others);
      return { source: 'fallback', products: others.map(p => ({ id: p.id, name: p.name, price_vnd: price(p) })) };
    }
    case 'show_products': {
      const ids = [...new Set((Array.isArray(a.product_ids) ? a.product_ids : []).map(str).filter(Boolean))].slice(0, 3);
      if (!ids.length) return { error: 'Cần ít nhất 1 product_id.' };
      const { data } = await db.from('products').select('id').in('id', ids).eq('is_active', true);
      const found = ids.filter(id => (data ?? []).some(p => p.id === id));   // keep the model's order
      if (!found.length) return { error: 'Không tìm thấy sản phẩm đang bán với các id này.' };
      ctx.showProducts(found);
      return { shown: found.length, missing: ids.length - found.length || undefined };
    }
    case 'handoff_to_staff': {
      ctx.handoff(str(a.reason) || 'ai_request');
      return { ok: true, note: 'Đã yêu cầu chuyển nhân viên. Không cần viết thêm trả lời dài.' };
    }
    default:
      return { error: 'Tool không tồn tại: ' + call.name };
  }
}

/**
 * Products whose name appears in the answer, in the order they are mentioned (accents and case ignored).
 * A shortened name also counts ("Áo sơ mi Oxford" for "Áo sơ mi Oxford dài tay"): the first 3–4 words, if long enough.
 */
export function productsMentioned(text: string, seen: { id: string; name: string }[]): string[] {
  const hay = strip(text);
  const found: { id: string; at: number }[] = [];
  for (const product of seen) {
    const words = strip(product.name).split(/\s+/).filter(Boolean);
    const variants = [words.join(' '), words.slice(0, 4).join(' '), words.slice(0, 3).join(' ')].filter(v => v.length >= 8);
    const at = Math.min(...variants.map(v => hay.indexOf(v)).filter(i => i >= 0), Infinity);
    if (at !== Infinity && !found.some(f => f.id === product.id)) found.push({ id: product.id, at });
  }
  return found.sort((a, b) => a.at - b.at).map(f => f.id);
}

/** Never throws: errors go back to the model as data so it can recover or hand off. */
export async function executeTool(call: ToolCall, ctx: ToolContext): Promise<unknown> {
  try { return await run(call, ctx); }
  catch (error) { return { error: 'Tool lỗi: ' + (error instanceof Error ? error.message : String(error)) }; }
}
