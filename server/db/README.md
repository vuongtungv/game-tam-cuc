# Database Layer (`server/db`)

Thư mục này dùng cho kết nối cơ sở dữ liệu, schema/migrations và repositories ở giai đoạn tiếp theo:

- `client.js` — kết nối PostgreSQL hoặc SQLite (qua biến môi trường `DATABASE_URL`)
- `migrations/` — các file migration tạo bảng `users`, `sessions`, `matches`, `match_players`
- `repositories/` — truy vấn dữ liệu tách biệt khỏi route/controller
