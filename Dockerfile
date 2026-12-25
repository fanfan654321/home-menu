FROM node:22-alpine

WORKDIR /app

# 零第三方依赖，无需联网安装 npm 包，x86_64 与 ARM64 飞牛 NAS 均可秒速构建
COPY package.json server.js ./
COPY src ./src
COPY public ./public

RUN mkdir -p /app/data/uploads

ENV NODE_ENV=production \
    PORT=3000 \
    DATA_DIR=/app/data

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1

CMD ["node", "--no-warnings", "server.js"]
