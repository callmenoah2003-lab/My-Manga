# The Dead Came Ashore

## Triển khai bằng GitHub và Cloudflare Pages

1. Trong Cloudflare, mở **Workers & Pages → Create application → Pages → Connect to Git**.
2. Kết nối tài khoản GitHub và cấp quyền cho repo `My-Manga`.
3. Chọn nhánh `main`. Đặt **Framework preset** là **None**, để trống **Build command** và **Root directory**, nhập `site` vào **Build output directory**.
4. Bấm **Save and Deploy**. Cloudflare cấp địa chỉ `.pages.dev`.

[Tài liệu tích hợp Git của Cloudflare Pages](https://developers.cloudflare.com/pages/get-started/git-integration/)

## 2. Tạo nơi lưu dữ liệu

1. Trong Cloudflare Dashboard, mở **D1 SQL Database** và tạo cơ sở dữ liệu `manga`.
2. Chọn cơ sở dữ liệu đó → **Console**. Mở tệp **Manga-Khoi-Tao-D1.sql**, sao chép toàn bộ nội dung vào Console rồi chọn **Execute**. Kiểm tra bảng `chapters` có sẵn **Tập 1 · Linh cảm**.
3. Mở **R2 Object Storage** và tạo bucket `manga-pages`. Ảnh chương bạn tải lên từ trang quản trị sẽ lưu ở đây. Giữ bucket ở chế độ riêng tư.

[Tài liệu D1 Console](https://developers.cloudflare.com/d1/get-started/)

## 3. Nối cơ sở dữ liệu và kho ảnh vào Pages

Quay lại dự án Pages → **Settings → Bindings → Add**. Chọn môi trường **Production** nếu màn hình có bộ chọn.

| Loại | Variable name | Tài nguyên |
|---|---|---|
| D1 database | `DB` | `manga` |
| R2 bucket | `MEDIA` | `manga-pages` |

[Tài liệu cấu hình bindings của Cloudflare](https://developers.cloudflare.com/pages/functions/bindings/)

## 4. Đặt mật khẩu quản trị và bật mã email

Vào **Settings → Variables and Secrets → Add**. Chọn **Secret** hoặc **Encrypt** cho các giá trị bí mật.

| Tên biến | Giá trị |
|---|---|
| `ADMIN_PASSWORD` | Mật khẩu quản trị mới của bạn, ít nhất 12 ký tự |
| `READER_AUTH_SECRET` | Chuỗi ngẫu nhiên riêng, ít nhất 24 ký tự |
| `RESEND_API_KEY` | Khóa API từ Resend để gửi mã đăng nhập |
| `READER_FROM_EMAIL` | Địa chỉ gửi thuộc tên miền đã xác minh trên Resend |

`ADMIN_PASSWORD`, D1 và R2 đủ để dùng trang quản trị. Ba mục còn lại trong bảng là phần cài đặt cho email đăng nhập độc giả. Bạn có thể cấu hình phần email sau khi đã kiểm tra website đọc truyện.

Sau khi lưu, vào **Deployments**, mở menu của lần triển khai gần nhất và chọn **Retry deployment** để áp dụng cấu hình. Mỗi lần đẩy thay đổi lên nhánh `main`, Cloudflare sẽ tự triển khai lại.

## 5. Thử trên website

- Trang chủ và trình đọc mở được qua địa chỉ `.pages.dev`.
- Thêm `/admin/` để vào trang quản trị và đăng nhập bằng mật khẩu bạn vừa đặt.
- Thêm `/dang-nhap/` để thử nhận mã bằng email của bạn khi Resend đã sẵn sàng.
- Gửi một bình luận thử từ trang chi tiết truyện và duyệt trong trang quản trị để kiểm tra.

Tập hoặc bình luận từng tạo trong bản xem trước sẽ không tự chuyển sang D1 mới.
