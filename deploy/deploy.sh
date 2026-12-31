#!/usr/bin/env bash
# Cập nhật server: ./deploy.sh         sao lưu, pull develop, build, migrate, khởi động lại
#                  ./deploy.sh seed    thêm bước chạy seeder (đưa quyền các vai trò về đúng ma trận)
set -euo pipefail
cd "$(dirname "$0")"

if [ ! -f .env ]; then
  (umask 077; printf 'DB_PASSWORD=%s\nAPP_KEY=%s\n' "$(openssl rand -hex 24)" "$(openssl rand -hex 16)" > .env)
fi

git -C .. pull --ff-only
git -C ../../quanlydetai-frontend pull --ff-only
docker compose build api web
docker compose up -d --wait postgres
docker compose up -d redis

mkdir -p ../../backups
(umask 077; docker compose exec -T postgres pg_dump -U quanlydetai -Fc quanlydetai < /dev/null > "../../backups/$(date +%Y%m%d-%H%M%S).dump")

docker compose run --rm -T api node ace.js migration:run --force < /dev/null
docker compose up -d
if [ "${1:-}" = seed ]; then
  docker compose run --rm -T api node ace.js db:seed < /dev/null
fi
docker compose ps
