# Tam Cúc

Game bài dân gian Việt Nam tổ chức theo cấu trúc **monorepo 3 thư mục** (`shared/`, `server/`, `web/`) chạy trên Node.js (Express 5) + **PostgreSQL**. Hỗ trợ chơi với 1–3 máy (bàn 2, 3, 4 người), đăng ký/đăng nhập tài khoản, lưu lịch sử ván đấu, bảng xếp hạng và sẵn sàng mở rộng sang chơi online nhiều người (PvP).

## Chạy cục bộ với PostgreSQL

### Cách 1: Chạy PostgreSQL bằng Docker Compose (khuyên dùng)

```bash
npm install
cp .env.example .env
docker compose up -d postgres
npm run db:migrate
npm run dev
```

Hoặc chạy toàn bộ cả App + PostgreSQL trong Docker:

```bash
docker compose up -d --build
```

### Cách 2: Dùng PostgreSQL đã cài sẵn / Cloud (Neon, Supabase, Railway...)

1. Điền `DATABASE_URL` vào file `.env` (ví dụ `postgresql://user:pass@host:5432/tam_cuc?sslmode=require`).
2. Chạy `npm run db:migrate` (hoặc để `AUTO_MIGRATE=true` server sẽ tự chạy khi khởi động).
3. Chạy `npm start` hoặc `npm run dev` và truy cập `http://localhost:3000`.

*(Nếu chưa cấu hình `DATABASE_URL`, trò chơi đấu với máy vẫn hoạt động bình thường với tư cách khách; các tính năng tài khoản, lịch sử đấu và bảng xếp hạng sẽ tự kích hoạt ngay khi có `DATABASE_URL`.)*

## Cấu trúc Monorepo

```text
├── shared/                           # Dùng chung cho cả Server và Web
│   ├── engine/tam-cuc.js             # Luật chơi Tam Cúc (PvE + PvP + lọc chống gian lận)
│   ├── constants.js                  # Hằng số dùng chung (cỡ bàn, tên quân, mốc hòa, thời gian)
│   └── index.js
├── server/                           # Backend Express 5 + PostgreSQL
│   ├── index.js                      # Entry point, auto-migrate & graceful shutdown
│   ├── app.js                        # Express app, gzip, security headers, static cache
│   ├── config/env.js                 # Biến môi trường (.env)
│   ├── db/
│   │   ├── pool.js                   # Kết nối pg.Pool & transaction
│   │   ├── migrate.js                # Runner chạy SQL migrations
│   │   ├── migrations/001_init.sql   # Bảng users, sessions, matches, match_players, user_stats
│   │   └── repositories/             # user-repo, session-repo, match-repo
│   ├── middlewares/                  # auth.js, security.js, error-handler.js
│   ├── routes/                       # health.js, api.js, auth.js, matches.js
│   ├── services/room-manager.js      # Quản lý phòng PvE/PvP server-authoritative
│   └── utils/                        # password.js (scrypt), cookies.js, validate.js
├── web/                              # Frontend trình duyệt
│   ├── index.html, app.js, account.js, sound.js, style.css
│   └── assets/                       # Ảnh và font tự host đã tối ưu dung lượng
├── tests/test.js                     # Bộ kiểm thử tổng thể
├── Dockerfile                        # Container production (Node 20 Alpine, non-root, healthcheck)
└── docker-compose.yml                # Triển khai nhanh App + PostgreSQL 16
```

## API Chính (`/api/v1`)

| Method | Endpoint | Mô tả |
| :--- | :--- | :--- |
| `GET` | `/health` | Kiểm tra trạng thái server & kết nối PostgreSQL |
| `POST` | `/api/v1/auth/register` | Tạo tài khoản, hash mật khẩu bằng `scrypt`, cấp `HttpOnly` session cookie |
| `POST` | `/api/v1/auth/login` | Đăng nhập |
| `POST` | `/api/v1/auth/logout` | Đăng xuất & hủy session trong PostgreSQL |
| `GET` | `/api/v1/auth/me` | Thông tin tài khoản hiện tại & thống kê |
| `PATCH` | `/api/v1/auth/profile` | Đổi tên hiển thị & ảnh đại diện |
| `POST` | `/api/v1/matches/pve` | Lưu kết quả ván đấu với máy & cập nhật `user_stats` |
| `GET` | `/api/v1/matches/me` | Lịch sử các ván đấu gần nhất của người dùng |
| `GET` | `/api/v1/leaderboard` | Bảng xếp hạng tổng điểm |

## Kiểm thử

```bash
npm test
```
