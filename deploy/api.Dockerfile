FROM node:22-alpine AS build
WORKDIR /src
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# develop đang có sẵn lỗi typecheck nên phải bỏ qua khi build
RUN node ace build --ignore-ts-errors && cp -r resources prompts build/ && cp -r database/seed_data build/database/
RUN cd build && npm ci --omit=dev --no-audit --no-fund

FROM node:22-alpine
# pg_dump/pg_restore cho chức năng sao lưu, cùng bản 17 với server
RUN apk add --no-cache postgresql17-client tzdata
WORKDIR /app
COPY --from=build /src/build ./
CMD ["node", "bin/server.js"]
