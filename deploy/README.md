# Deploy

Server cần git, Docker và Docker Compose. Hai repo đặt cạnh nhau, nhánh `develop`:

```bash
git clone -b develop https://github.com/Halovi-Vietnam/quanlydetai-api.git
git clone -b develop https://github.com/Halovi-Vietnam/quanlydetai-frontend.git
cd quanlydetai-api/deploy && bash deploy.sh seed
```

Lần sau chạy `bash deploy.sh`, thêm `seed` khi cần cập nhật danh mục và phân quyền. `.env` (mật khẩu DB, APP_KEY) tự sinh ở lần đầu, không commit. Bản sao lưu nằm ở `backups/` cạnh hai repo.

`db:seed` chạy lại nhiều lần được. Các phần sau chỉ chạy khi có biến môi trường:

| Biến | Tác dụng |
|---|---|
| `SEED_ADMIN_PASSWORD` | Mật khẩu admin khi tạo mới |
| `SEED_DEMO=true` | Tài khoản và dữ liệu demo, không dùng trên DB thật |
| `SEED_STUDENT_PASSWORD` | Tạo tài khoản cho mọi sinh viên trong danh mục |
| `SEED_TEST_PASSWORD_RETEST`, `SEED_TEST_PASSWORD_GUEST` | Tài khoản kiểm thử theo sheet `01_AUT_DSTK` |

```bash
export SEED_TEST_PASSWORD_RETEST=... SEED_TEST_PASSWORD_GUEST=...
docker compose run --rm -e SEED_TEST_PASSWORD_RETEST -e SEED_TEST_PASSWORD_GUEST api \
  node ace.js db:seed --files=database/seeders/29_test_accounts_seeder.js
```
