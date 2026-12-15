# 自己部署用的镜像（配合 docker-compose.yml）：镜像里只装依赖与源码；建表、导入词条数据包、构建都在容器启动时由
# docker/entrypoint.sh 做——构建要连库（/dict 目录页在构建时预渲染），镜像构建阶段连不上 compose 里的数据库。
FROM node:24-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# 依赖单独一层：只改源码时不用重装
COPY package.json package-lock.json ./
COPY prisma/schema.prisma prisma/schema.prisma
RUN npm ci --no-audit --no-fund && npm cache clean --force

COPY . .
# 源码指纹：容器启动时与上次构建时的比对，代码没变就不重新构建
RUN npx prisma generate \
 && find src public prisma scripts lists dataset docker next.config.ts tsconfig.json eslint.config.mjs package-lock.json -type f -print0 \
    | sort -z | xargs -0 sha256sum | sha256sum | cut -c1-16 > .source-hash

ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 AUDIO_DIR=/app/storage/audio
EXPOSE 3000
CMD ["sh", "docker/entrypoint.sh"]
