# Gợi ý mua kèm bằng Apriori

Python 3.10 trở lên, chỉ dùng thư viện chuẩn. Chạy các lệnh dưới đây từ thư mục gốc dự án.

Công cụ gom mỗi đơn `completed` hoặc `delivered` thành một tập sản phẩm: nhiều màu, size hoặc số lượng của cùng sản phẩm chỉ được đếm một lần trong một đơn. Chỉ giữ sản phẩm đang bán. Đơn hủy, đang xử lý và thông tin cá nhân không được dùng.

Apriori sinh tập phổ biến theo từng mức, loại ứng viên có tập con không phổ biến; mặc định tối đa 3 sản phẩm/tập, tối thiểu 2 đơn, support ≥ 0,02, confidence ≥ 0,2 và lift > 1. Mỗi luật có một sản phẩm ở vế phải. Đây là phần cài đặt Python của dự án, không cần mlxtend.

## Chạy demo riêng, không kết nối Supabase

```powershell
python backend/apriori/demo_transactions.py --output frontend/.expo/apriori/demo_transactions.csv
python backend/apriori/build_rules.py --input frontend/.expo/apriori/demo_transactions.csv --output frontend/.expo/apriori/demo_report.json
```

CSV có hai cột `transaction_id,product_id`, mỗi dòng là một món trong một giao dịch. Bộ sinh mặc định tạo 300 giỏ với seed 23; UUID sản phẩm là UUID demo, không phải ID sản phẩm trên Supabase. File kết quả nằm trong thư mục .expo được Git bỏ qua. Không chèn đơn hàng hay thay đổi tồn kho.

Báo cáo JSON gồm ngưỡng, số giỏ, các luật và đánh giá trên phép chia 80/20 với seed cố định. Chỉ phần train được dùng để sinh luật và xếp sản phẩm bán chạy. Sau đánh giá, bộ luật dùng để xuất được huấn luyện lại trên toàn bộ dữ liệu.

Precision@3: lần lượt giữ một món của từng giỏ test có ít nhất hai món, dự đoán tối đa 3 món còn lại; số đoán trúng chia cho 3 kể cả khi mô hình trả ít hơn 3 món. Query coverage là tỷ lệ truy vấn test nhận được ít nhất một gợi ý. Không gộp gợi ý dự phòng vào chỉ số Apriori.

Kết quả chạy mẫu seed 23 ngày 06/12/2026: 240 giỏ train, 60 giỏ test, 142 truy vấn; bộ luật từ cả 300 giỏ có 28 luật.

| Mô hình | Precision@3 | Query coverage |
|---|---:|---:|
| Apriori | 0,4131 | 100% |
| Bán chạy trong train | 0,3333 | 100% |

Đây là kết quả trên dữ liệu giả lập được tạo với các mẫu mua kèm. Chưa chứng minh chất lượng trên đơn thật và không nên dùng làm chỉ số nghiệm thu thực tế.

## Đọc dữ liệu thật và xem kết quả trước

Đặt `SUPABASE_URL` và `SUPABASE_SERVICE_ROLE_KEY` trong môi trường của terminal backend. Có thể dùng service_role JWT hoặc secret key mới `sb_secret_...`. Không đưa key vào mã nguồn, frontend/.env hoặc biến EXPO_PUBLIC. Công cụ không tự nạp file .env của app.

```powershell
python backend/apriori/build_rules.py --supabase --output frontend/.expo/apriori/live_report.json
```

Lệnh này chỉ đọc và xuất báo cáo. Việc tải dùng phân trang theo ID cho cả sản phẩm và đơn hàng, không dừng ở trang đầu tiên. Dữ liệu vận hành có thể thay đổi trong lúc đọc; chạy vào lúc ít phát sinh đơn để kết quả ổn định.

## Cập nhật luật đã xem xét lên Supabase

Chạy migration `database/migrations/17_apriori_publish.sql` sau các migration 01–16. Migration tạo RPC `replace_association_rules`, chỉ service_role được gọi, kiểm tra sản phẩm và chỉ số trước khi thay toàn bộ luật trong một transaction. Lỗi không làm mất bộ luật cũ; các lần thay luật đồng thời được tuần tự hóa.

```powershell
python backend/apriori/build_rules.py --supabase --output frontend/.expo/apriori/live_report.json --publish
```

Lệnh đọc lại dữ liệu và huấn luyện lại trước khi publish; file báo cáo ghi chính bộ luật được gửi. Nếu không sinh được luật, công cụ giữ nguyên dữ liệu cũ và báo lỗi. Chỉ dùng thêm `--allow-empty` khi chủ động muốn xóa bộ luật. Nguồn CSV bị chặn khỏi lệnh publish.

Không có lịch tự chạy được cài đặt. Có thể chạy tay trước buổi trình bày.

## Hiển thị trên ứng dụng

Trang sản phẩm và giỏ hàng đọc association_rules hiện có, chỉ áp dụng luật khi có đủ toàn bộ vế trái. Sản phẩm đã có trong giỏ, ngừng bán hoặc hết hàng bị loại; sản phẩm trùng được gộp. Thứ tự ưu tiên là lift rồi confidence.

Nếu chưa có luật áp dụng, app hiển thị gợi ý phối cùng từ sản phẩm còn hàng, ưu tiên khác danh mục và cùng nhóm khách. Nhãn của gợi ý dự phòng không khẳng định có bằng chứng mua cùng. Không cần migration 17 để đọc luật hoặc hiển thị dự phòng; migration này chỉ phục vụ publish. Công cụ AI cũng đã sửa điều kiện khớp toàn bộ vế trái; triển khai lại Edge Function để áp dụng sửa đổi đó trên máy chủ.

## Kiểm thử

```powershell
python -B -m unittest discover -s backend/apriori -p "test_*.py" -v
cd frontend
npm run test:recommendations
npm run test:checkout
```

Bộ kiểm thử so Apriori với cách liệt kê vét cạn trên các giỏ nhỏ ngẫu nhiên, kiểm tra chỉ số chính xác, tách train/test, phân trang, chặn publish CSV, tính đầy đủ của vế trái và quyền cập nhật database.
