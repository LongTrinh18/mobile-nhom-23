# Cloud — Mobile Nhóm 23

Hướng dẫn mới cho B/C: [Google Auth, chạy Android và đưa các thay đổi lên GitHub](docs/HUONG_DAN_B_C_AUTH_GITHUB.md). Google OAuth cần development build, làm theo tài liệu này thay cho Expo Go.

Ứng dụng bán quần áo nhiều chi nhánh, khách đặt online và **nhận hàng tại cửa hàng**. Có chatbot tư vấn size/giá/sản phẩm và gợi ý sản phẩm (Apriori).

| Phần | Công nghệ |
|---|---|
| App | React Native, Expo, TypeScript |
| Backend + Database | Supabase (PostgreSQL, Auth, Storage, RLS) |

## Cấu trúc thư mục

```
mobile-nhom-23/
├── frontend/                 App Expo
│   ├── .env.example          Mẫu cấu hình (commit)
│   ├── .env                  Cấu hình thật (KHÔNG commit, mỗi người tự tạo)
│   └── src/
│       ├── app/              Màn hình (expo-router)
│       ├── api/              Hàm gọi Supabase — màn hình chỉ gọi qua đây
│       └── lib/supabase.ts   Tạo client Supabase dùng chung
├── database/
│   ├── migrations/           01_schema → 02_functions → 03_seed → 04_rls
│   ├── docs/                 ERD (mở bằng app.diagrams.net)
│   └── README.md             Hướng dẫn chi tiết dựng database
├── backend/                  Dùng từ tuần 5 (chatbot, Apriori)
└── docs/                     Tài liệu nhóm
```

## Gợi ý sản phẩm

Đã có gợi ý mua kèm ở trang sản phẩm và giỏ hàng, kèm phương án dự phòng khi ít dữ liệu. Xem [cách sinh và đánh giá luật Apriori](backend/apriori/README.md). Công cụ Python chạy độc lập; dữ liệu demo không được ghi thành đơn hàng thật. Migration 17 phục vụ cập nhật bộ luật từ backend.

## Web quản trị

[Hướng dẫn kiểm tra tính năng trên máy ảo và web quản trị](docs/HUONG_DAN_KIEM_TRA_TINH_NANG.md).

**Kiểm tra 07/12/2026:** cục bộ đạt 250/250 kiểm thử và 8/8 bộ giao diện; **chưa đạt phân quyền trên Supabase thật** vì anonymous vẫn đọc được tồn nội bộ. Xem [báo cáo tích hợp, quyền và gói SQL xử lý](docs/KIEM_TRA_TICH_HOP_VA_PHAN_QUYEN_2026-12-07.md).

Web quản trị dùng chung frontend Expo tại `/admin/login`: đăng nhập, tổng quan, [quản lý và xử lý đơn hàng](docs/QUAN_LY_VA_XU_LY_DON_HANG.md), [phiếu bán hàng/biên nhận in và lưu PDF](docs/PHIEU_BAN_HANG_VA_BIEN_NHAN.md), [tồn kho theo chi nhánh](docs/TON_KHO_CHI_NHANH.md), [lập và xác nhận phiếu nhập](docs/PHIEU_NHAP_KHO.md), [xuất kho và điều chỉnh tồn có lịch sử](docs/XUAT_KHO_VA_DIEU_CHINH_TON.md), [hộp thư nhân viên dùng chung chat hiện có](docs/HOP_THU_NHAN_VIEN_WEB.md) và [quản lý sản phẩm, SKU, giá, màu, size, ảnh](docs/QUAN_LY_SAN_PHAM.md). Admin quản lý danh mục toàn hệ thống; nhân viên (`manager`) chỉ xem, xử lý đơn và nhập/xuất/điều chỉnh kho trong chi nhánh được phân công. Hộp thư giữ nhóm Hỏi chung dùng chung cho nhân viên hợp lệ. Backend kiểm tra quyền bằng RPC/RLS; ngừng kinh doanh giữ lịch sử giao dịch. Cần migration 18–25 và frontend tương ứng. Xem [hướng dẫn chạy và phân quyền](docs/WEB_QUAN_TRI.md).

## Expo SDK 58

Frontend đã nâng lên Expo SDK 58, React 19.3 và React Native 0.88. Xem [hướng dẫn nâng cấp và chạy Android](docs/SDK58_UPGRADE.md). Sau khi đổi SDK cần build/cài lại development build; bản SDK 57 cũ không dùng cho SDK 58.

## Bắt đầu nhanh

Yêu cầu: Node.js 22.13+ (nhánh 22) hoặc 24.3+ (nhánh 24), app **Expo Go** trên điện thoại (hoặc máy ảo Android).

```bash
git clone <repo-url>
cd mobile-nhom-23/frontend
npm install
```

Tạo file `.env` (xem mục bên dưới), rồi chạy:

```bash
npx expo start -c
```

Quét mã QR bằng Expo Go. `-c` để xóa cache — bắt buộc mỗi lần sửa `.env`.

## Cấu hình `.env`

```powershell
cd frontend
Copy-Item .env.example .env      # Git Bash / macOS: cp .env.example .env
```

Mở `frontend/.env`, điền 2 giá trị (xin B gửi riêng qua tin nhắn, hoặc tự lấy nếu có quyền vào project):

| Biến | Lấy ở đâu trên Supabase | Ví dụ |
|---|---|---|
| `EXPO_PUBLIC_SUPABASE_URL` | Project Settings → Data API → **Project URL** | `https://abcdxyz.supabase.co` |
| `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Project Settings → **API Keys** → Publishable key | `sb_publishable_...` |

Lưu ý khi điền:
- URL **chỉ phần gốc**, KHÔNG có `/rest/v1/` ở cuối (thư viện tự thêm).
- Không bọc giá trị trong dấu nháy, không có khoảng trắng quanh dấu `=`.
- Không tạo `.env` (hoặc để trống 2 giá trị) → app chạy với 5 sản phẩm mẫu để demo giao diện.

## Dựng database (chỉ B làm 1 lần)

1. Supabase → **Database → Extensions** → bật `pg_cron`.
2. Supabase → **SQL Editor** → tab **New** → dán toàn bộ từng file rồi bấm **Run** (Ctrl + Enter), đúng thứ tự tên file:
   `01_schema` → `02_functions` → `03_seed` → `04_rls` → `05_customer_groups` → `05_delivery_schema` → `06_home_sections` → `06_order_functions` → `07_buy_now` → `08_auth_profiles` → `09_fix_checkout_flow` → `10_notifications` → `11_support_chat` → `12_product_reviews` → `13_ai_assistant` → `14_resume_ai` → `15_assistant_cards` → `16_brand_cloud` → `17_apriori_publish`
   (app hiện tại cần đủ tới file 16; trợ lý AI cần thêm Edge Function — xem `backend/README.md`; chi tiết từng file ở `database/README.md`).
   Kiểm tra toàn bộ migration trên máy, không cần Supabase: `cd frontend && npm run test:checkout`.
3. Tạo tài khoản test và gán vai trò: xem `database/README.md`.

Có thể chạy từ VS Code bằng extension **PostgreSQL** (Microsoft) hoặc `psql`, dùng chuỗi kết nối ở nút **Connect → Connection String → Session pooler**. Chuỗi này chứa mật khẩu database — không lưu vào file nào trong repo.

## Tài khoản test

| Email | Vai trò |
|---|---|
| `khach@test.com` | Khách hàng |
| `quanly@test.com` | Quản lý chi nhánh CN01 |
| `admin@test.com` | Admin |

Mật khẩu: hỏi B.

## Gọi dữ liệu trong app

Màn hình import từ `src/api`, không gọi Supabase trực tiếp:

```ts
import { getCatalog, getProductDetail, addToCart, placeOrder, friendlyMessage, imageUrl } from '@/api';

const items = await getCatalog({ categorySlug: 'ao-thun', sort: 'price_asc' });
```

| File | Chức năng |
|---|---|
| `catalogApi.ts` | Sản phẩm, danh mục, chi nhánh, tồn kho, bảng size |
| `cartApi.ts` | Giỏ hàng |
| `orderApi.ts` | Đặt đơn, xem đơn, hủy / đổi trạng thái |
| `authApi.ts` | Đăng ký, đăng nhập, hồ sơ |
| `adminApi.ts` | Nhập hàng, đổi vai trò, upload ảnh/video |
| `errors.ts` | Mã lỗi + `friendlyMessage()` để hiện thông báo tiếng Việt |

Quy tắc: đơn hàng và tồn kho **chỉ ghi qua hàm** (`placeOrder`, `updateOrderStatus`, `createStockReceipt`/`confirmStockReceipt`, `createStockOperation`/`confirmStockOperation`). Từ migration 22, `restock` cũ bị chặn; phiếu chỉ đổi tồn khi xác nhận, xuất/điều chỉnh giảm không vượt lượng chưa giữ. Ghi thẳng vào bảng sẽ bị database từ chối.

## Bảo mật

- `.env.example` chỉ chứa giá trị mẫu — **không** điền key thật.
- Trong `frontend/` chỉ dùng **publishable key**. Tuyệt đối không đưa secret key (`sb_secret_...`), `service_role`, mật khẩu database hay API key LLM vào app — mọi biến `EXPO_PUBLIC_*` đều bị đóng gói vào app.
- Gửi key cho nhau qua tin nhắn riêng, không gửi trong nhóm công khai.

## Lỗi thường gặp

| Hiện tượng | Cách xử lý |
|---|---|
| Sửa `.env` nhưng app vẫn dùng giá trị cũ | Chạy lại `npx expo start -c` |
| Lỗi 404 khi gọi API | URL trong `.env` có `/rest/v1/` ở cuối → xóa đi |
| `Invalid API key` | Copy thiếu key, hoặc dán nhầm key khác project |
| App hiện "chưa kết nối máy chủ" | `.env` chưa có hoặc sai tên biến |
| Ảnh không hiện | Chưa upload ảnh vào bucket, hoặc sai tên file so với `product_media.path` |
| Đặt hàng báo hết hàng | Đúng nghiệp vụ: SKU đó hết ở chi nhánh đã chọn, chọn chi nhánh khác |
