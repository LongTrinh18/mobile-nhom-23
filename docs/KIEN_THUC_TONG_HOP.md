# Tổng hợp kiến thức dự án Cloud Mobile — Nhóm 23

> Tài liệu gom toàn bộ kiến thức của repo `mobile-nhom-23` vào một chỗ: sản phẩm làm gì, công nghệ, cấu trúc code, luồng nghiệp vụ, database Supabase, cách chạy, kiểm thử, quy trình làm việc nhóm và các điểm còn mở.
> Tổng hợp từ mã nguồn tại commit `ebc5b4f` (main), ngày 15/11/2026.
> Chi tiết riêng về Supabase: xem [SUPABASE_TRONG_DU_AN.pdf](SUPABASE_TRONG_DU_AN.pdf).

---

## Mục lục

1. [Sản phẩm là gì](#1-sản-phẩm-là-gì)
2. [Công nghệ](#2-công-nghệ)
3. [Cấu trúc thư mục](#3-cấu-trúc-thư-mục)
4. [Kiến trúc frontend](#4-kiến-trúc-frontend)
5. [Màn hình và điều hướng](#5-màn-hình-và-điều-hướng)
6. [Quản lý trạng thái (Context)](#6-quản-lý-trạng-thái-context)
7. [Luồng nghiệp vụ chính](#7-luồng-nghiệp-vụ-chính)
8. [Quy định nghiệp vụ (con số cần nhớ)](#8-quy-định-nghiệp-vụ-con-số-cần-nhớ)
9. [Backend = Supabase (tóm tắt)](#9-backend--supabase-tóm-tắt)
10. [Xác thực](#10-xác-thực)
11. [Cách chạy dự án](#11-cách-chạy-dự-án)
12. [Kiểm thử](#12-kiểm-thử)
13. [Bảo mật](#13-bảo-mật)
14. [Quy trình làm việc nhóm](#14-quy-trình-làm-việc-nhóm)
15. [Lịch sử phát triển](#15-lịch-sử-phát-triển)
16. [Điểm còn mở & hướng phát triển](#16-điểm-còn-mở--hướng-phát-triển)
17. [Thuật ngữ](#17-thuật-ngữ)
18. [Câu hỏi tự kiểm tra](#18-câu-hỏi-tự-kiểm-tra)

---

## 1. Sản phẩm là gì

Ứng dụng di động bán quần áo **nhiều chi nhánh** (thương hiệu Cloud, 3 cửa hàng ở TP.HCM). Khách:

- xem sản phẩm theo nhóm khách hàng (Nam / Nữ / Trẻ em / Em bé), danh mục, bộ sưu tập, bán chạy;
- xem **tồn kho từng chi nhánh** theo đúng SKU (màu + size) đang chọn;
- thêm vào giỏ (chọn từng món để thanh toán, kiểu Shopee/TikTok Shop) hoặc **Mua ngay**;
- đặt hàng **COD** theo 2 cách nhận: **nhận tại cửa hàng** (pickup) hoặc **giao tận nơi** (delivery);
- xem lịch sử đơn, hủy đơn khi còn được hủy;
- đăng nhập bằng email/mật khẩu hoặc **Google**.

Vai trò trong hệ thống: **khách vãng lai**, **khách hàng** (customer), **quản lý chi nhánh** (manager), **admin**. Manager/admin hiện thao tác trên Supabase Dashboard (không có màn quản trị trên mobile — nằm ngoài phạm vi).

Dự kiến (chưa làm): chatbot tư vấn size/giá/chính sách (RAG) và gợi ý “thường mua cùng” bằng **Apriori** — đã có bảng `store_policies` (cột vector), `chat_messages`, `association_rules` và màn `chatbot` hiển thị “Sắp ra mắt”.

Ngoài phạm vi (theo `docs/PROJECT_SCOPE.md`): thanh toán online thật, API hãng vận chuyển thật, cổng quản trị trên mobile.

---

## 2. Công nghệ

| Lớp | Công nghệ | Ghi chú |
|---|---|---|
| App | **React Native 0.86**, **Expo SDK 57**, **TypeScript 6** | Chạy Android, iOS, Web |
| Điều hướng | **Expo Router 57** (file-based, `typedRoutes`) | Mỗi file trong `src/app/` là một màn |
| Biên dịch | React 19.2 + **React Compiler** (`experiments.reactCompiler`) | |
| Backend | **Supabase**: PostgreSQL, Data API (PostgREST), Auth, Storage, RLS, pg_cron, pgvector | Không có server riêng |
| Thư viện Supabase | `@supabase/supabase-js` 2.x | 1 client dùng chung |
| Lưu cục bộ | `@react-native-async-storage/async-storage` | Session, “đã xem gần đây” |
| OAuth | `expo-web-browser`, `expo-linking`, `expo-crypto` (PKCE) | Scheme `cloudshop` |
| Giao diện | Font **TikTok Sans**, `@expo/vector-icons` (Ionicons), `expo-image` | Theme Cloud: xanh `#1D63F0` + tím `#6D4AFF` (nút/banner chuyển màu), giá đỏ hồng `#E11D48`, nền nhạt `#F5F7FC`; bố cục kiểu TikTok Shop |
| Kiểm thử | `node --test` + **PGlite** (Postgres chạy trong Node) | Test cả migration SQL |
| Quản lý công việc | Jira (Scrum, sprint 1 tuần), GitHub PR | |

---

## 3. Cấu trúc thư mục

```
mobile-nhom-23/
├── frontend/                      App Expo
│   ├── app.json                   tên, scheme "cloudshop", package com.cloudshop.mobile
│   ├── .env.example               mẫu URL + publishable key (commit); .env thật KHÔNG commit
│   ├── scripts/*.test.cjs         test tự động (auth, cart, catalog, home, product, checkout)
│   └── src/
│       ├── app/                   MÀN HÌNH (Expo Router)
│       │   ├── _layout.tsx        Stack gốc + Provider (Auth → Cart → RecentView)
│       │   ├── (tabs)/            4 tab: index (Trang chủ), orders, notifications, account
│       │   ├── products/          index (danh sách), [id] (chi tiết)
│       │   ├── auth/              login, register, callback (Google)
│       │   ├── cart.tsx, checkout.tsx, checkout/success.tsx, chatbot.tsx
│       ├── api/                   gọi Supabase theo chức năng (catalog, cart, order, auth, admin)
│       ├── services/              logic app: chuyển dữ liệu DB → kiểu UI, auth Google, checkout
│       ├── context/               AuthContext, CartContext, RecentViewContext
│       ├── components/            navigation/, shop/, ui/
│       ├── data/                  dữ liệu tĩnh: mock-catalog, nhóm khách, màu, khối trang chủ
│       ├── lib/                   supabase.ts (client), pkce-crypto.ts, uuid.ts, feedback.ts
│       ├── navigation/            routes.ts (đích điều hướng an toàn), useLogicalBack.ts
│       ├── theme/theme.ts         màu, khoảng cách, bo góc, cỡ chữ dùng chung
│       └── types/shop.ts          “hợp đồng dữ liệu” giữa A/B/C (Product, CartItem…)
├── database/
│   ├── migrations/01 → 09         SQL chạy theo thứ tự tên file
│   ├── scripts/                   tạo + upload ảnh sản phẩm lên Storage
│   ├── docs/ERD_App_quan_ao.drawio
│   └── README.md                  hướng dẫn dựng DB, tài khoản test, kiểm tra nhanh
├── backend/                       (tuần 5) Edge Function chatbot, script Apriori — chưa có mã
└── docs/                          phạm vi, use case, hợp đồng A-B-C, hướng dẫn, báo cáo
```

---

## 4. Kiến trúc frontend

```
Màn hình (src/app)  ──►  Context (Auth, Cart, RecentView)
        │                         │
        ▼                         ▼
   services/ (adapter, auth-service, checkout)  ──►  api/ (catalogApi, cartApi, orderApi…)
                                                          │
                                                          ▼
                                               lib/supabase.ts  ──►  Supabase
```

**Nguyên tắc chính:**

1. **Màn hình không gọi Supabase trực tiếp** — chỉ qua `src/api` (hoặc service/context).
2. **Hai lớp kiểu dữ liệu:** `api/types.ts` khớp cột database (snake_case); `types/shop.ts` là kiểu UI (camelCase, ví dụ `priceVnd`, `skuId`). `services/catalog-service.ts` là **adapter** chuyển đổi — đổi tên bảng thì chỉ sửa adapter, không sửa từng màn.
3. **Chế độ mock:** không có `.env` → `supabase = null`, `getCatalog()` trả `mockCatalog` (5 sản phẩm, 3 chi nhánh) để demo giao diện. Có `.env` nhưng sai bảng/quyền → **báo lỗi kèm nút thử lại**, không âm thầm rơi về mock.
4. **Lỗi có mã:** database báo `MÃ_LỖI: chi tiết` → `unwrap()` chuyển thành `ApiError` → `friendlyMessage()` ra câu tiếng Việt.
5. **Theme tập trung:** mọi màu/kích thước lấy từ `theme.ts`; vùng chạm tối thiểu 44px.
6. **Tiền:** số nguyên VND, hiển thị `₫149.000` bằng `formatVnd` (không dùng `Intl` vì Hermes hỗ trợ không đều).

**Thành phần giao diện:** `Button`, `Input`, `ProductCard`, `ProductSection`, `HomeProductSections`, `ProductPicture`, `CategoryPicture`, `CatalogStatus` (loading/lỗi/rỗng), `Price`, `Text`, `TopToolbar`, `ProductToolbar`, `DestinationState` (trạng thái trống/sắp ra mắt).

---

## 5. Màn hình và điều hướng

| Đường dẫn | File | Nội dung |
|---|---|---|
| `/` | `(tabs)/index.tsx` | Trang chủ: chọn nhóm khách Nam/Nữ/Trẻ em/Em bé, bán chạy, bộ sưu tập, sản phẩm vừa xem |
| `/orders` | `(tabs)/orders.tsx` | Lịch sử đơn, trạng thái tiếng Việt, nút đăng nhập nhanh cho khách vãng lai |
| `/notifications` | `(tabs)/notifications.tsx` | Thông báo (khung) |
| `/account` | `(tabs)/account.tsx` | Hồ sơ, đăng nhập/đăng xuất |
| `/products` | `products/index.tsx` | Danh sách, tìm kiếm, lọc |
| `/products/[id]` | `products/[id].tsx` | Chi tiết: ảnh, chọn màu/size, tồn kho theo chi nhánh, bảng size, Thêm vào giỏ / Mua ngay, chia sẻ |
| `/cart` | `cart.tsx` | Giỏ: tích chọn từng món, đổi chi nhánh, gợi ý chi nhánh còn hàng, voucher, thanh toán dính đáy |
| `/checkout` | `checkout.tsx` | Chọn pickup/delivery, thông tin người nhận, voucher, đặt COD |
| `/checkout/success` | `checkout/success.tsx` | Kết quả đơn |
| `/auth/login`, `/auth/register` | | Email/mật khẩu + Google |
| `/auth/callback` | | Nhận deep link Google OAuth |
| `/chatbot` | | “Sắp ra mắt” |

**Điều hướng an toàn (`navigation/routes.ts`):**

- `AppTarget` là kiểu đích điều hướng có kiểm tra kiểu.
- `safeReturnTarget(raw)` chỉ chấp nhận đường dẫn nội bộ trong danh sách cho phép (chặn `//`, `\`, `#`, quá dài) → chống **open redirect** sau đăng nhập.
- `routeContext` chỉ giữ các tham số ngữ cảnh trong whitelist (`origin`, `audience`, `q`, `productId`, `mode`…).
- `backTarget` + `useLogicalBack`: nút Back đi theo **cấu trúc** (chi tiết → danh sách/Home/giỏ tuỳ `origin`; checkout mua ngay → lại sản phẩm; success → đơn hàng), không theo lịch sử ngẫu nhiên.
- `_layout.tsx` luôn render navigator kể cả khi font chưa tải, vì trả `null` sẽ làm Expo Router **mất deep link** (link chia sẻ sản phẩm, callback Google).

---

## 6. Quản lý trạng thái (Context)

Thứ tự bọc ở `_layout.tsx`: `SafeAreaProvider → AuthProvider → CartProvider → RecentViewProvider`.

### AuthContext
- Nghe `supabase.auth.onAuthStateChange` + `getSession()` lúc khởi động.
- Khi đổi người dùng: xoá hồ sơ cũ, tải hồ sơ mới (`loadMyProfile`).
- Dùng **`epoch`** (bộ đếm) để bỏ kết quả về muộn của tài khoản trước → không lẫn dữ liệu khi đổi tài khoản nhanh.
- Không gọi database ngay trong callback auth (auth-js đang giữ khoá) → đẩy sang `setTimeout`.
- `AppState`: foreground → `startAutoRefresh()`, nền → `stopAutoRefresh()`.

### CartContext (phức tạp nhất)
- **Đã đăng nhập:** giỏ nằm ở bảng `cart_items` trên server; mỗi thao tác gọi API rồi tải lại.
- **Khách vãng lai:** giỏ nằm trong bộ nhớ app, khoá dòng = `skuId:branchId`.
- `hydrateCart` (cart-adapter) ghép dòng giỏ với catalog → giá, ảnh, `maxAvailable` (tồn ở chi nhánh đang chọn), `bestAvailable` (nhiều nhất một chi nhánh bất kỳ có).
- `run()` **tuần tự hoá** thao tác (đang bận thì từ chối), giữ trạng thái server khi lỗi, bỏ kết quả nếu tài khoản đổi giữa chừng.
- Chọn món: món mới thêm mặc định được chọn; món bị xoá rời khỏi danh sách chọn; lựa chọn khác giữ nguyên.
- `submitOrder()`: tải lại giỏ → kiểm tra các món chọn còn đủ → `placeCartOrder` với `idempotencyKey` → bỏ các món đã đặt khỏi giỏ cục bộ → tải lại (lỗi tải lại **không** khiến người dùng đặt lại).
- Giảm số lượng luôn được phép (để sửa dòng vượt tồn); tăng phải trong giới hạn tồn và ≤ 10.

### RecentViewContext
- Lưu tối đa **10** sản phẩm vừa xem vào AsyncStorage (`@cloud_recent_views`), mới nhất lên đầu, có “Xoá lịch sử”.

---

## 7. Luồng nghiệp vụ chính

### 7.1 Xem sản phẩm
Home/Search đọc view `v_product_catalog` (đã gộp giá cuối, ảnh đại diện, tổng tồn, điểm đánh giá, % giảm). Chi tiết sản phẩm tải song song: SKU, media, tồn theo chi nhánh (`v_inventory_available`), bảng size (ưu tiên bảng riêng sản phẩm, không có thì bảng danh mục). Hết hàng ở tổ hợp SKU + chi nhánh → khoá nút mua.

### 7.2 Giỏ hàng
Thêm vào giỏ → RPC `add_to_cart` (cộng dồn, tối đa 10). Giỏ cho phép tích chọn từng món; nếu chi nhánh hiện tại thiếu hàng, app cảnh báo và **gợi ý đổi sang chi nhánh còn hàng** (`find_fulfilling_branches`).

### 7.3 Đặt hàng

```
Checkout ─► chọn cách nhận ─► điền tên, SĐT (chuẩn hoá), địa chỉ nếu giao ─► voucher (tuỳ chọn)
        ─► placeCartOrder (từ giỏ) | placeOrder (Mua ngay)
        ─► server: chống gọi lặp → kiểm tra → khoá tồn kho → chọn chi nhánh → tính tiền → tạo đơn + giữ hàng
        ─► /checkout/success
```

- **Pickup:** bắt buộc chọn chi nhánh; chi nhánh đó phải đủ **tất cả** món; miễn phí ship.
- **Delivery:** server tự chọn **chi nhánh gần nhất đủ hàng**; không chi nhánh nào đủ → báo món thiếu, không tạo đơn một phần.
- **Mua ngay** gọi `place_order` — không đụng giỏ. **Từ giỏ** gọi `place_cart_order` — xoá đúng các món đã đặt trong cùng giao dịch.
- **Giá luôn do server tính** — app gửi `variant_id` + số lượng, không gửi giá.
- **Idempotency key** (uuid) tạo một lần cho mỗi lần thanh toán; bấm lại/ mạng chập chờn → nhận lại đúng đơn cũ, không tạo đơn trùng.

### 7.4 Vòng đời đơn

| Cách nhận | Trạng thái |
|---|---|
| Pickup | `pending → confirmed → ready_for_pickup → completed` (quá 3 ngày chưa nhận → `expired`) |
| Delivery | `pending → confirmed → shipping → delivered` hoặc `delivery_failed` |
| Hủy | Khách hủy khi `pending`/`confirmed`; manager hủy thêm được `ready_for_pickup`; `pending` quá 24 giờ tự hủy |

Tồn kho: đặt đơn → `reserved +n`; hủy/hết hạn → `reserved −n`; hoàn thành/xuất giao → `quantity −n, reserved −n`; giao thất bại → `quantity +n`. **Có thể bán = quantity − reserved.**

---

## 8. Quy định nghiệp vụ (con số cần nhớ)

| Quy định | Giá trị |
|---|---|
| Số lượng mỗi SKU trong giỏ/đơn | 1 – 10 |
| Số SKU khác nhau mỗi đơn | tối đa 20 |
| Phí giao hàng | 30.000₫ |
| Miễn phí ship | tiền hàng sau giảm **> 500.000₫**, hoặc voucher `FREESHIP` (chỉ đơn giao) |
| Voucher | `CLOUD10` giảm 10% tiền hàng; `FREESHIP` miễn phí ship |
| Tổng tiền | `subtotal − discount + shipping_fee` (ràng buộc trong DB) |
| Bán kính giao | 30 km từ chi nhánh (giả định “trong TP.HCM”, chưa chốt) |
| Hạn nhận tại cửa hàng | 3 ngày kể từ `ready_for_pickup` |
| Tự hủy đơn chờ | `pending` quá 24 giờ |
| Mã đơn | `DH` + `yyyymmdd` (giờ VN) + `-` + 4 số, ví dụ `DH20261113-0001` |
| Thanh toán | chỉ COD |
| Size | áo XS–XXL, quần 28–36, trẻ em theo chiều cao 60–160 cm |
| Mã SKU | `{mã SP}-{MÀU}-{SIZE}`, ví dụ `AT001-BLACK-M` |
| Ảnh | `products/{mã SP}/{mã màu}/{số}.webp` trong bucket `product-images` |
| Bán chạy | đơn `completed` + `delivered` trong 30 ngày |

Quy định gốc (QD01–QD37, trạng thái đơn, mã lỗi) nằm ở Google Sheet “Thiet_ke_du_lieu_App_quan_ao”, các tab hậu tố “(mới)”.

---

## 9. Backend = Supabase (tóm tắt)

> Đầy đủ: [SUPABASE_TRONG_DU_AN.pdf](SUPABASE_TRONG_DU_AN.pdf).

- **18 bảng** (14 tuần 1 + `vouchers`, `collections`, `collection_products`, `product_reviews`), khoá `uuid`, tiền số nguyên.
- **View** `v_product_catalog`, `v_inventory_available` với `security_invoker = true` (tôn trọng RLS).
- **Hàm RPC** `security definer` + `set search_path = public` + `revoke … from public, anon`: `find_fulfilling_branches`, `place_order`, `place_cart_order`, `add_to_cart`, `update_order_status`, `restock`, `set_user_role`, `ensure_my_profile`, `get_home_best_sellers`.
- **RLS** là ranh giới bảo mật thật: dữ liệu danh mục ai cũng xem; giỏ/đơn/chat chỉ của mình; manager xem đơn chi nhánh mình; admin quản lý danh mục. **Không ai ghi thẳng** `orders`, `order_items`, `inventory` (revoke cả ở mức bảng). Khách chỉ được `UPDATE` các cột cá nhân của `profiles` (không tự nâng role).
- **Storage:** bucket public `product-images`, `product-video`; chỉ admin upload.
- **pg_cron:** `expire-overdue-orders` (phút 0 mỗi giờ), `cancel-stale-pending-orders` (phút 30 mỗi giờ).
- **Migration:** chạy theo thứ tự tên file `01_schema → 02_functions → 03_seed → 04_rls → 05_customer_groups → 05_delivery_schema → 06_home_sections → 06_order_functions → 07_buy_now → 08_auth_profiles → 09_fix_checkout_flow`. Không sửa file đã chạy — thêm file mới.

Những gì file `09_fix_checkout_flow.sql` sửa (bài học rà soát):

1. `place_buy_now_order` (07) luôn lỗi vì thiếu cột NOT NULL mới → xoá, “Mua ngay” dùng `place_order`.
2. Đặt từ giỏ xong món vẫn còn trong giỏ → thêm `place_cart_order`.
3. Tràn số `int` khi tính giảm giá; kiểm tra vùng giao theo chi nhánh bất kỳ thay vì chi nhánh thực giao.
4. Bán chạy bỏ sót đơn giao `delivered`.
5. Người ngoài nhận `INVALID_TRANSITION` (lộ đơn tồn tại) → đổi thành `ORDER_NOT_FOUND`.
6. `restock` lọt quyền khi tài khoản không có hồ sơ (so sánh với `NULL`).
7. Policy `using (true)` làm lộ bộ sưu tập đang ẩn.

---

## 10. Xác thực

- **Email/mật khẩu:** `signUp` (gửi `full_name` trong metadata), `signInWithPassword`, `signOut({ scope: 'local' })` — chỉ đăng xuất thiết bị hiện tại.
- **Hồ sơ:** trigger `handle_new_user` tạo `profiles` (role luôn `customer`, không lấy từ metadata). Thiếu hồ sơ → RPC `ensure_my_profile()`.
- **Google OAuth (PKCE):** `signInWithOAuth` (bỏ chuyển hướng tự động) → `WebBrowser.openAuthSessionAsync` → Google → Supabase → deep link `cloudshop://auth/callback?code=…` → kiểm tra URL → `exchangeCodeForSession` → tải hồ sơ → quay đúng màn hình trước khi đăng nhập.
  - Lưu “ý định đăng nhập” vào AsyncStorage, hạn 10 phút; chỉ đổi code **một lần**.
  - Kiểm tra `/auth/v1/settings` trước để báo rõ khi Google chưa bật.
  - **Không chạy được trong Expo Go** (không sở hữu scheme riêng) → cần development build.
  - Không bao giờ hiển thị URL provider, mã code hay token trong thông báo lỗi.
- **PKCE trên Hermes:** `lib/pkce-crypto.ts` bổ sung `crypto.getRandomValues` và `crypto.subtle.digest('SHA-256')` bằng `expo-crypto`.

---

## 11. Cách chạy dự án

### Nhanh nhất (Expo Go, không Google)

```powershell
cd frontend
npm install
Copy-Item .env.example .env      # điền URL + publishable key; bỏ qua nếu muốn chạy mock
npx expo start -c                # -c bắt buộc mỗi lần sửa .env
```

Quét QR bằng Expo Go, hoặc nhấn `a` để mở máy ảo Android.

### Development build Android (cần cho Google OAuth)

```powershell
$env:JAVA_HOME = 'C:\Program Files\Android\Android Studio\jbr'
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
npm run android:build -- --no-bundler          # expo run:android, build APK debug tại máy
adb -e reverse tcp:8081 tcp:8081
npm start -- --dev-client --lan --port 8081 --clear
```

Thư mục `android/` do Expo sinh tự động — không sửa tay, không commit. Build lại khi đổi native dependency hoặc `app.json`.

### Bản web để xem nhanh
`.claude/launch.json` có cấu hình `web-demo` (cổng 8081, ép rỗng biến Supabase → chế độ mock) và `web-supabase` (cổng 8082, dùng `.env` thật).

### Dựng database (người B làm 1 lần)
Bật `pg_cron` → tạo 2 bucket public → chạy migration 01 → 09 trong SQL Editor → tạo 3 tài khoản test (`khach@`, `quanly@`, `admin@test.com`) và gán role bằng SQL → (tuỳ chọn) upload ảnh bằng `database/scripts/upload-product-images.mjs`.

---

## 12. Kiểm thử

| Lệnh (trong `frontend/`) | Kiểm tra |
|---|---|
| `npm run test:auth` | Luồng Auth, callback Google, hồ sơ (giả lập phản hồi Auth) |
| `npm run test:cart` | Logic giỏ hàng |
| `npm run test:catalog` | Nhóm khách hàng / danh mục |
| `npm run test:home` | Khối trang chủ, bán chạy, bộ sưu tập |
| `npm run test:product` | Chi tiết sản phẩm & đặt hàng |
| `npm run test:checkout` | **Chạy toàn bộ migration 01 → 09 trên PGlite** rồi kiểm tra luồng đặt hàng dưới RLS |
| `npm test` | Tất cả |
| `npm run lint`, `npx tsc --noEmit` | Lint, kiểm tra kiểu |

**Kỹ thuật đáng học ở `checkout-flow.test.cjs`:** dựng giả các phần Supabase (role `anon`/`authenticated`/`service_role`, schema `auth`/`storage`/`cron`, hàm `auth.uid()` đọc `request.jwt.claim.sub`), bỏ các extension không có (`vector`, `pg_cron`), rồi hàm `as(uid, sql)` chạy câu lệnh với đúng role + JWT như PostgREST. Nhờ vậy test được cả RLS và hàm SQL mà không cần project Supabase.

Giới hạn: test tự động **không thay** được lần đăng nhập Google thật; build APK và nghiệm thu Google chưa được làm (theo `docs/HUONG_DAN_B_C_AUTH_GITHUB.md`).

`docs/TEST_PLAN_A.md` có 20 ca kiểm thử thủ công (T01–T20) cho phần catalog/giỏ/checkout.

---

## 13. Bảo mật

- Trong app **chỉ** publishable key (`sb_publishable_…`). Mọi biến `EXPO_PUBLIC_*` bị đóng gói vào app → ai cũng đọc được.
- Tuyệt đối không đưa vào frontend/GitHub: secret key / `service_role`, mật khẩu hay chuỗi kết nối database, Google Client Secret, API key LLM.
- RLS là ranh giới thật; giá và tồn kho luôn kiểm tra lại trên server; `maxAvailable` trong giỏ chỉ là ảnh chụp để hiển thị, **không phải** giữ hàng.
- Hàm `security definer` phải: tự kiểm tra `auth.uid()`/vai trò, `set search_path`, thu hồi quyền gọi khỏi `anon`.
- Không suy ra quyền từ `user_metadata` (người dùng tự sửa được).
- Chống open redirect sau đăng nhập (`safeReturnTarget`), kiểm tra chặt callback OAuth.
- Gửi key cho nhau qua tin nhắn riêng; `.env` nằm trong `.gitignore`.
- Script upload ảnh hỏi secret key bằng ô nhập ẩn, không lưu vào file.

---

## 14. Quy trình làm việc nhóm

**Phân vai:**

| Người | Phụ trách |
|---|---|
| **A** | Khung app Expo, theme, component dùng chung, điều hướng, màn Home/danh sách/chi tiết, tích hợp catalog Supabase, đăng nhập Google |
| **B** | Database Supabase: ERD, schema, hàm, seed, RLS, Storage, migration tuần 2 (giao hàng, tìm chi nhánh, đặt hàng), cấp URL/key |
| **C** | Giỏ hàng, checkout COD, tài khoản, lịch sử đơn |

**Hợp đồng giữa các phần (`docs/CONTRACT_B_C.md`, `types/shop.ts`):** kiểu `CartItem`/`Product` dùng chung; `CartProvider` ở layout gốc; khoá dòng giỏ khách `skuId:branchId` để tồn kho các chi nhánh không bị gộp; đổi tên bảng thì chỉ sửa adapter.

**Quy trình mỗi việc (Jira + GitHub):**
1. Jira: To Do → In Progress, ghi mô tả + tiêu chí nghiệm thu.
2. Tạo nhánh theo mã việc, ví dụ `feature/SCRUM-7-shared-components`.
3. Code, test, commit (`SCRUM-7 feat: …`).
4. Mở Pull Request vào `main`, thành viên khác review (B review SQL/Auth, C review giỏ/đặt hàng).
5. Dán link PR + ảnh/video vào Jira, Done sau khi nghiệm thu.
6. Daily Scrum: hôm qua xong gì, hôm nay làm gì, vướng gì.

Sprint 1 “Week 1 Foundation”: 19–28/10/2026, 20 issue.

---

## 15. Lịch sử phát triển

| Ngày | Người | Nội dung |
|---|---|---|
| 21/10 | LongTrinh18 | Khởi tạo dự án Expo |
| 22/10 | LongTrinh18 | Tổ chức thư mục frontend / backend / database |
| 26/10 | LongTrinh18 | Component frontend và màn sản phẩm |
| 29/10 | NMinnh0926 | Database tuần 1: schema, hàm, seed, RLS + lớp API frontend |
| 29/10 | VinhC1126 | Giao diện auth, giỏ hàng, checkout COD |
| 08/11 | NMinnh0926 | Database tuần 2: giao hàng, tìm chi nhánh, đặt hàng mới (B2, B5, B6) |
| 08/11 | LongTrinh18 | Tích hợp giao diện mua sắm, Supabase và Google Auth Android |
| 12/11 | VinhC1126 | Hoàn thiện giỏ hàng, thanh toán, lịch sử đơn |
| 13/11 | NMinnh0926 | Migration 09 sửa luồng đặt hàng + test toàn bộ migration |
| 13/11 | NMinnh0926 | Sửa logic giỏ/đặt hàng, làm lại giao diện kiểu TikTok Shop |
| 13/11 | NMinnh0926 | Ảnh sản phẩm cho bucket, báo cáo giao diện PDF |

---

## 16. Điểm còn mở & hướng phát triển

- **Google OAuth:** provider chưa bật trên Supabase, chưa nghiệm thu bằng tài khoản thật; migration 08 cần triển khai lên cloud.
- **Bán kính giao 30 km** là giả định, chưa chốt.
- **Chatbot (tuần 5):** Edge Function giữ API key LLM, đọc `size_charts`, `store_policies` (embedding 1536 chiều — phải khớp model chọn), ghi tin `assistant` bằng `service_role`.
- **Apriori:** script Python đọc `order_items`, ghi `association_rules`; app đã có `getRecommendations()` chờ dữ liệu.
- **Đánh giá sản phẩm:** bảng có sẵn nhưng khách chưa tự viết được.
- **Màn quản lý cho manager** (xác nhận đơn, nhập hàng) chưa có trên app; API `updateOrderStatus`, `restock` đã sẵn.
- Danh mục nữ/trẻ em/em bé mới có định nghĩa, chưa có sản phẩm + tồn kho thật.
- Thông báo (tab Notifications) mới là khung.
- CI/CD, build EAS (kế hoạch sprint sau).

---

## 17. Thuật ngữ

| Thuật ngữ | Nghĩa |
|---|---|
| **SKU / variant** | Một tổ hợp sản phẩm + màu + size, đơn vị tồn kho nhỏ nhất |
| **Pickup / Delivery** | Nhận tại cửa hàng / giao tận nơi |
| **COD** | Thanh toán khi nhận hàng |
| **reserved_quantity** | Số đang giữ cho đơn chưa hoàn tất |
| **RLS** | Row Level Security — chính sách quyền theo từng dòng của Postgres |
| **RPC** | Gọi hàm SQL qua API: `supabase.rpc('ten_ham', {...})` |
| **security definer / invoker** | Hàm/view chạy bằng quyền người tạo / người gọi |
| **PostgREST** | Thành phần Supabase tự sinh REST API từ database |
| **Publishable key** | Khoá công khai định danh project (thay anon key cũ) |
| **service_role / secret key** | Khoá bỏ qua RLS — chỉ dùng ở server |
| **PKCE** | Cơ chế OAuth an toàn cho app di động (code_verifier + code_challenge S256) |
| **Idempotency key** | Mã duy nhất cho một lần thao tác, gửi lại không tạo bản ghi trùng |
| **Deep link / scheme** | Liên kết mở thẳng vào app, ví dụ `cloudshop://auth/callback` |
| **Development build** | Bản app tự build có native code riêng (khác Expo Go) |
| **Mock mode** | Chạy bằng dữ liệu mẫu khi chưa cấu hình Supabase |
| **Migration** | File SQL thay đổi database, chạy theo thứ tự, không sửa lại file đã chạy |
| **PGlite** | Postgres biên dịch sang WebAssembly, chạy trong Node để test |
| **Apriori** | Thuật toán khai phá luật kết hợp (support, confidence, lift) |
| **RAG** | Chatbot trả lời dựa trên tài liệu tìm được bằng embedding |

---

## 18. Câu hỏi tự kiểm tra

1. Vì sao để publishable key trong app mà vẫn an toàn? Cái gì thật sự bảo vệ dữ liệu?
2. Tại sao app không được `insert` thẳng vào `orders` mà phải gọi `place_order`?
3. `FOR UPDATE` theo thứ tự `(branch_id, variant_id)` giải quyết hai vấn đề gì?
4. Idempotency key được tạo khi nào, gửi lại khi nào, và server xử lý thế nào khi trùng?
5. Khác nhau giữa `place_order` và `place_cart_order`? Vì sao xoá giỏ phải nằm cùng giao dịch?
6. Đơn delivery chọn chi nhánh thế nào? Khi nào báo `NO_BRANCH_AVAILABLE`, khi nào `OUT_OF_DELIVERY_AREA`?
7. Một đơn 3 món, tiền hàng 520.000₫, dùng `CLOUD10`, giao tận nơi — tổng tiền bao nhiêu? *(Gợi ý: giảm 52.000₫ → còn 468.000₫ ≤ 500.000₫ nên tính ship 30.000₫ → 498.000₫.)*
8. Đơn chuyển `shipping` rồi `delivery_failed` thì `quantity` và `reserved_quantity` thay đổi ra sao qua từng bước?
9. Vì sao view phải có `security_invoker = true`?
10. Làm sao chặn khách tự đổi `role` thành `admin` trong `profiles`?
11. Vì sao Google OAuth không chạy được trong Expo Go?
12. `epoch` trong AuthContext/CartContext dùng để chống lỗi gì?
13. Vì sao khoá dòng giỏ của khách vãng lai là `skuId:branchId`?
14. Test `checkout-flow` giả lập `auth.uid()` thế nào để kiểm tra RLS không cần Supabase?
15. Muốn sửa một hàm đã triển khai, nên sửa file migration cũ hay tạo file mới? Vì sao?
