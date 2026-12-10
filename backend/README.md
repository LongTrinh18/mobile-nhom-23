# Backend — Edge Functions và script

Supabase vẫn là backend chính (API tự sinh từ bảng, hàm SQL trong `database/migrations/`, phân quyền RLS). Thư mục này chứa phần chạy ngoài database:

| Thư mục | Nội dung |
|---|---|
| `supabase/functions/shop-assistant/` | Trợ lý AI trả lời trong "Chat với cửa hàng" (Gemini, giai đoạn test) |
| [`apriori/`](apriori/README.md) | Sinh luật mua kèm, dữ liệu demo riêng, đánh giá 80/20 và cập nhật luật qua RPC dành cho backend |

## Trợ lý AI `shop-assistant`

**Luồng:** khách gửi tin → app gọi `shop-assistant` (kèm JWT của khách) → function đọc dữ liệu **bằng quyền của khách** (RLS), gọi Gemini với 10 công cụ → ghi câu trả lời vào `support_messages` → app nhận qua Realtime. Khách bấm "Gặp nhân viên", AI tự chuyển, hoặc AI lỗi / quá 30 lượt mỗi giờ → cuộc trò chuyện chuyển cho nhân viên.

| File | Vai trò |
|---|---|
| `index.ts` | Nhận yêu cầu, kiểm tra quyền, giới hạn lượt, ghi trả lời / chuyển nhân viên, ghi `ai_usage` |
| `prompt.ts` | System prompt cố định + ngữ cảnh hồ sơ khách |
| `tools.ts` | 10 công cụ chỉ đọc (tìm sản phẩm, tồn kho, size theo bảng size, đơn hàng, chính sách, cửa hàng, mua kèm, thẻ sản phẩm, chuyển nhân viên) |
| `providers/gemini.ts` | Gọi Gemini `generateContent` (function calling) |
| `providers/fallback.ts` | Model chính quá tải (503) / hết hạn mức (429) / quá chậm → thử model dự phòng |
| `providers/types.ts` | Giao diện chung — thêm `providers/claude.ts` sau này mà không sửa file khác |

### Cài đặt (làm 1 lần)

1. **Database:** chạy `database/migrations/13_ai_assistant.sql` trong SQL Editor.
2. **API key Gemini:** Google AI Studio → **Get API key** → tạo key (gói Free). **Không** dán key vào app hay `frontend/.env`.
3. **Deploy function** (chọn một cách):
   - **Dashboard, 1 file (dễ nhất):** Supabase → **Edge Functions** → **Deploy a new function** → **Via Editor** → tên `shop-assistant` → xóa code mẫu trong `index.ts`, dán toàn bộ `backend/deploy/shop-assistant.index.ts` (bản gộp 5 file) → **Deploy**. Giữ **Verify JWT** bật. Sửa code thì sửa trong `supabase/functions/shop-assistant/` rồi gộp lại, không sửa bản gộp.
   - **Dashboard, 5 file:** như trên nhưng tạo đủ 5 file đúng đường dẫn như bảng (`providers/` là thư mục con).
   - **CLI qua Docker** (máy chưa cài Node): tạo Personal access token ở supabase.com/dashboard/account/tokens rồi chạy trong thư mục `backend`:
     ```powershell
     docker run --rm -it -v "${PWD}:/work" -w /work -e SUPABASE_ACCESS_TOKEN=<token> tbt-dev:1 `
       npx --yes supabase@latest functions deploy shop-assistant --project-ref <mã-project> --use-api
     ```
     (Mã project là phần `xxxx` trong `https://xxxx.supabase.co`. Thu hồi token sau khi xong.)
4. **Secrets:** Supabase → **Edge Functions** → **Secrets** → thêm:

   | Tên | Giá trị | Bắt buộc |
   |---|---|---|
   | `GEMINI_API_KEY` | key vừa tạo | có |
   | `GEMINI_MODEL` | mặc định `gemini-3.8-flash`; có thể đổi `gemini-3.6-flash`, `gemini-3.5-flash-lite` | không |
   | `GEMINI_FALLBACK_MODELS` | model dự phòng theo thứ tự, mặc định `gemini-3.6-flash,gemini-3.5-flash-lite`; `none` để tắt | không |
   | `GEMINI_THINKING` | mức "suy nghĩ": mặc định `low` (chat nhanh); `medium`, `high`, `minimal` (không dùng cho 3.8 Flash) hoặc `off` | không |
   | `GEMINI_TIMEOUT_MS` | thời gian chờ mỗi lần gọi Gemini, mặc định `45000` (45 giây) | không |
   | `AI_MAX_PER_HOUR` | mặc định `30` lượt / khách / giờ | không |

   `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` do Supabase tự cấp. Nếu project chỉ dùng key mới (`sb_publishable_…` / `sb_secret_…`) và function báo thiếu key, thêm 2 secret `SB_PUBLISHABLE_KEY` và `SB_SECRET_KEY`.

### Thử

1. Đăng nhập tài khoản **khách test** → **Chat với cửa hàng** → hỏi "Cao 1m70 nặng 60kg mặc áo thun size gì?".
2. Thấy "Trợ lý đang trả lời…" rồi câu trả lời có nhãn **Trợ lý AI** (thường 3–10 giây).
3. Bấm **Gặp nhân viên** → đăng nhập `quanly@test.com` trên trình duyệt → Tôi → Hộp thư khách hàng: cuộc trò chuyện hiện **Chờ trả lời**.
4. Theo dõi lượt dùng / lỗi: SQL Editor → `select outcome, model, input_tokens, output_tokens, error, created_at from ai_usage order by created_at desc limit 20;`

Nếu function chưa deploy hoặc lỗi, app **tự chuyển cho nhân viên** — tin của khách không bị bỏ sót.

### Lưu ý gói Free của Gemini

- Google **dùng nội dung gửi lên để cải thiện sản phẩm** ở gói Free: chỉ dùng tài khoản và đơn hàng **test**. Công cụ đã không gửi số điện thoại / địa chỉ, nhưng tin khách tự gõ thì vẫn được gửi đi.
- Quá giới hạn (429) hoặc model quá tải (503 "high demand", hay gặp ở gói Free) → tự thử model dự phòng; tất cả đều bận → trợ lý báo bận và chuyển nhân viên. Xem giới hạn thật ở AI Studio → Rate limit.
- Cột `ai_usage.model` là model đã trả lời; cột `error` ghi các lần thử thất bại (vd `gemini-3.8-flash: Gemini 503 …`).
- Trước khi cho khách thật dùng: chuyển sang gói trả phí hoặc thêm `providers/claude.ts` (xem kế hoạch).

### Kiểm thử trên máy (không cần key)

`cd frontend && npm run test:assistant` — giả lập Gemini và database: kiểm tra vòng gọi công cụ (giữ nguyên `thoughtSignature`), lỗi 429, tìm kiếm không dấu, gợi ý size theo bảng size, không lộ thông tin cá nhân.
