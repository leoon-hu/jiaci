#!/bin/sh
# 容器启动：建表 / 升级 → 系统配置 → 词条数据包 → ECDICT 词典（可关）→ 构建（代码或站点地址变了才重新构建）→ 启动。
# 每一步都可以重复执行：已经做过的会跳过，所以重启、升级都走同一条路。
set -e
cd /app
mkdir -p /app/storage/audio

# 会话密钥：没配就生成一个存进数据卷，之后一直用它
if [ -z "$SESSION_SECRET" ]; then
  f=/app/storage/session-secret
  [ -s "$f" ] || node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))" > "$f"
  SESSION_SECRET=$(cat "$f")
  export SESSION_SECRET
fi

echo "== 数据库：建表 / 升级 =="
npx prisma migrate deploy
npx tsx prisma/seed.ts

echo "== 词条数据包（词条、AI 资料、内置词库、同类词；已导入过的版本会跳过）=="
npx tsx scripts/dataset.ts import

if [ "${ECDICT:-1}" != "0" ]; then
  echo "== ECDICT 词典（只在第一次下载约 66 MB 并导入，1–3 分钟；不要可以设 ECDICT=0）=="
  if npx tsx scripts/dict.ts load --download --if-empty --file /app/storage/ecdict.csv; then
    rm -f /app/storage/ecdict.csv
  else
    echo "!! ECDICT 没有导入成功（多半是下载不了），不影响使用：只是内置词库以外的词查不到词典释义。之后 docker compose restart app 会再试一次"
  fi
fi

KEY="$(cat .source-hash) ${SITE_URL:-}"
if [ "${SEO_ACTIVATION_ENABLED:-0}" = "1" ]; then
  node --import tsx scripts/activation.ts --check || exit 1
  KEY="$KEY activation:$(sha256sum "${SEO_ACTIVATION_DIR}/plan.json" | cut -d' ' -f1)"
fi
if [ ! -f .next/BUILD_KEY ] || [ "$(cat .next/BUILD_KEY)" != "$KEY" ]; then
  echo "== 构建（第一次要几分钟）=="
  rm -rf .next
  npx next build
  cp -r public .next/standalone/
  cp -r .next/static .next/standalone/.next/
  printf '%s' "$KEY" > .next/BUILD_KEY
fi

echo "== 启动：${SITE_URL:-http://localhost:3000} =="
exec node .next/standalone/server.js
