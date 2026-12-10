# Hộp thư nhân viên trên web quản trị

Cập nhật ngày 07/12/2026. Menu **Hộp thư**, trang `/admin/inbox` và `/admin/inbox/:id`. [Migration 25](../database/migrations/25_admin_support_inbox.sql) tích hợp chat hiện hữu của B (11, 13–15); không tạo hệ thống chat hoặc bảng hội thoại/tin nhắn thứ hai.

## Quyền hội thoại

| Người dùng | Hội thoại được phép |
|---|---|
| Admin | Toàn hệ thống, gồm Hỏi chung |
| Manager có chi nhánh đang hoạt động | Hội thoại của chi nhánh được phân công và Hỏi chung |
| Manager thiếu phân công/chi nhánh đóng | Không dùng hộp thư quản trị, kể cả Hỏi chung |
| Khách | Chỉ hội thoại của chính mình trong ứng dụng khách; không gọi API quản trị |
| Anon/thiếu profile | Không truy cập |

**Hỏi chung** là quy tắc hiện có của B: branch_id và order_id đều null, dùng chung cho nhân viên hợp lệ. Bộ lọc chi nhánh ở thanh quản trị mặc định vẫn kèm Hỏi chung; chọn **Chỉ hội thoại chi nhánh** để bỏ nhóm chung, hoặc **Chỉ Hỏi chung** để xem riêng. Giao diện ghi rõ nhóm dùng chung.

Hội thoại gắn đơn lấy quyền theo **chi nhánh hiện tại của đơn**, kể cả khi branch_id lưu trên hội thoại chưa được cập nhật. assigned_staff_id chỉ là thông tin tiếp nhận, không cấp quyền vượt chi nhánh. Nhân viên sở hữu hội thoại/đơn mua ở chi nhánh khác cũng không dùng quyền chủ khách hàng để đọc/gửi/đóng/trả AI cuộc đó.

Nếu khách đang hỏi một đơn ở chi nhánh A rồi mở hỗ trợ cho đơn khác ở chi nhánh B, cuộc cũ được kết thúc và mở cuộc mới. Tin nhắn cũ giữ ở cuộc A; không chuyển lịch sử riêng của A sang B. Chuyển từ Hỏi chung sang một đơn vẫn dùng hành vi cũ của B; lịch sử trước đó vốn là nhóm dùng chung.

## Danh sách và thao tác

Hộp thư có tìm tên khách/mã đơn/tin gần nhất, lọc nhóm hội thoại, trạng thái đang mở/đã kết thúc, AI/nhân viên/tin chưa đọc. Phân trang 25 cuộc; tổng và số tin chưa đọc tính trên toàn bộ kết quả sau lọc, trước phân trang. Đổi chi nhánh/bộ lọc đưa về trang đầu.

Chi tiết dùng lại **ChatThread** và các helper hiển thị tin của ứng dụng khách/nhân viên: bong bóng, thời gian/người gửi, thẻ sản phẩm/đơn theo dữ liệu và quyền có sẵn. Không sao chép lịch sử. Có thể:

- Đọc 50 tin gần nhất, tải tiếp tin cũ bằng mốc thời gian + ID; tin có cùng thời gian không mất hoặc lặp.
- Trả lời khách, tối đa 2000 ký tự. Tin nhân viên tự tiếp quản từ AI, cập nhật số chưa đọc và gửi thông báo cho khách qua hàm cũ.
- Trả cho AI hoặc kết thúc cuộc, có hộp xác nhận; cuộc đã đóng giữ lịch sử và không gửi thêm tin.
- Mở đơn liên quan bằng trang đơn quản trị; quyền đơn vẫn được backend kiểm tra riêng.
- Khi đọc lịch sử cũ, tạm ngừng tự cuộn cuối; **Về tin mới** bật lại cuộn tới tin mới.

Các thẻ sản phẩm dùng catalog công khai; thẻ đơn vẫn qua RLS orders/order_items. Nội dung khách tự viết trong Hỏi chung được xem theo quyền dùng chung, không có tính năng tự động ẩn/redact nội dung văn bản theo SKU/đơn được nhắc đến.

## Cập nhật và gửi lại tin

Dùng lại subscribeSupportInbox/subscribeSupportConversation của Supabase Realtime. Sự kiện chỉ yêu cầu tải lại từ RPC có kiểm tra quyền; không đưa thẳng payload sự kiện lên giao diện. Kiểm tra định kỳ 15 giây vẫn chạy để nhận thay đổi phân công/quyền kể cả không có sự kiện chat; có nút tải lại thủ công.

Mỗi lần gửi từ web có UUID riêng. Cột nullable mới `support_messages.client_request_id` và unique index `(sender_id, client_request_id)` giúp retry cùng nội dung/cuộc/người gửi trả lại tin đã lưu, không tạo tin hoặc thông báo lần hai. Dùng lại UUID cho nội dung/cuộc khác bị SUPPORT_REQUEST_CONFLICT. Kiểm tra quyền diễn ra trước tra cứu lần gửi cũ; không lấy tin đã gửi để vượt quyền sau khi bị chuyển chi nhánh.

Khi mất phản hồi, bong bóng có **Gửi lại** dùng đúng UUID. Nếu lần tải lại/Realtime đã tìm được tin server mang UUID đó, bong bóng tạm được thay bằng tin thật. Nút **Xóa** trên bong bóng lỗi chỉ bỏ bản tạm cục bộ, không xóa tin server. Tin đã lưu không có API sửa/xóa trên web.

Đổi tài khoản/phân công/phạm vi loại bản nhập và phản hồi cũ. Lỗi quyền/không tìm thấy xóa hội thoại và lịch sử khỏi màn hình, khóa nhập và xác minh lại context. Backend áp dụng quyền hiện tại ở mọi yêu cầu, không tin role/branch_id từ trình duyệt hoặc JWT metadata.

## Backend dùng lại và bổ sung

Dùng cùng `support_conversations`, `support_messages`, `notifications`, các hàm open/send/read/close/handoff/resume và Realtime cũ. Migration thay kiểm tra quyền trong hàm cũ và RLS để mobile/REST trực tiếp cũng không vượt phạm vi. Cấm ghi/sửa/xóa/truncate hai bảng từ client; chỉ SELECT theo RLS và thao tác qua RPC.

| RPC/helper | Vai trò |
|---|---|
| `can_staff_support(p_branch_id)` | Admin hoặc manager có chi nhánh hoạt động; Hỏi chung chỉ cho nhân viên hợp lệ |
| `can_read_support_conversation(p_conversation_id)` | Khách sở hữu với role customer, hoặc nhân viên có quyền theo chi nhánh hiện tại của đơn/cuộc |
| `get_admin_support_inbox(p_branch_id, p_scope, p_status, p_handler, p_search, p_limit, p_offset)` | total/unread_messages/items; scope all/branch/general; handler null/ai/staff/unread |
| `get_admin_support_thread(p_conversation_id, p_before_at, p_before_id, p_limit)` | conversation/messages/has_more; mặc định 50, tối đa 100 tin; hai trường cursor phải cùng có hoặc cùng null |
| `send_admin_support_message(p_conversation_id, p_body, p_request_id)` | Khóa cuộc, kiểm tra quyền/UUID, gọi send_support_message cũ và gắn khóa gửi trong cùng transaction |

API quản trị chỉ cấp EXECUTE cho authenticated và kiểm tra role trong hàm. Helper đọc được cấp cho authenticated để RLS sử dụng. Hàm handoff_to_staff vẫn hỗ trợ service_role không có auth.uid() để Edge Function chuyển AI sang nhân viên; đã có kiểm thử.

Khách giữ luồng mở/gửi/đọc/trả AI/đóng cũ. open_support_conversation dành cho role customer; nhân viên dùng hộp thư. Nhân viên không được gắn thẻ đơn ở chi nhánh khác vào tin gửi, kể cả trong Hỏi chung; chủ khách hàng vẫn hỏi về các đơn của chính mình qua luồng khách.

## Triển khai

1. Chạy các migration còn thiếu theo [database/README.md](../database/README.md) đến 24, rồi toàn bộ `25_admin_support_inbox.sql` bằng tài khoản quản trị database.
2. Cập nhật frontend và mở `/admin/inbox`. Không cần Edge Function mới riêng cho hộp thư; giữ shop-assistant hiện hữu nếu dùng AI.
3. Xác nhận `supabase_realtime` có hai bảng support_conversations/support_messages (migration 11 đã thêm nếu publication tồn tại). Không có Realtime vẫn tải định kỳ.
4. Nếu chạy lại migration cũ thay chat/RLS/hàm, áp dụng lại các migration sau đó đúng thứ tự và chạy **25 sau cùng**. Chạy lại 11/13/14 mà bỏ 25 sẽ khôi phục kiểm tra quyền cũ.
5. Host tĩnh cần xử lý route động `/admin/inbox/<UUID>`; không mở đường dẫn công khai bỏ qua đăng nhập.

```powershell
cd frontend
npm run test:admin:support
npm run test:support
npm test
npm run lint -- --no-cache
npm run typecheck
.\node_modules\.bin\expo.cmd export --platform web --output-dir .expo/admin-export
```

## Xác minh

17 kiểm thử mới với PostgreSQL nhúng PGlite, migration 01–25 và adapter: Admin/manager/Hỏi chung; nhân viên sở hữu cuộc ngoài chi nhánh; assigned_staff_id không vượt quyền; RLS tin/chi tiết; profile/chi nhánh không hợp lệ; luồng khách và AI service-role; gửi lại chỉ một tin/thông báo; đọc/trả AI/đóng; cursor cùng thời gian; phân trang/tìm literal; đổi chi nhánh đơn/phân công/role; gắn đơn trái quyền; giữ riêng lịch sử khi khách hỏi đơn khác chi nhánh; raw writes/truncate; chạy lại migration; API và điều hướng an toàn.

Tổng suite **250/250 đạt** (cục bộ; [Supabase thật còn lỗi quyền tồn kho](KIEM_TRA_TICH_HOP_VA_PHAN_QUYEN_2026-12-07.md)); lint, TypeScript và export web đạt. Edge production cục bộ bằng fixture Supabase đã thử danh sách 30 cuộc, Hỏi chung/chi nhánh, lọc/tìm/phân trang/reset, tải đủ 72 tin cũ, tiếp quản, mất phản hồi/gửi lại cùng UUID chỉ một tin và thông báo, polling/tin đến/đánh dấu đọc, trả AI, đóng cuộc, đường dẫn ngoài quyền, màn 390 px, đổi phân công xóa draft và thu hồi quyền lúc gửi. Không có JavaScript page errors. Ảnh/result tại `frontend/.expo/admin-support-qa/`, không commit.

Kiểm thử trình duyệt dùng fixture và nhánh polling khi WebSocket bị tắt, chưa xác minh truyền Realtime trên Supabase thật. SQL/RLS được thử trên PostgreSQL nhúng; chưa áp dụng migration hoặc gửi tin tới khách thật. Cần kiểm tra tích hợp bằng tài khoản được cấp sau triển khai.
