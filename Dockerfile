FROM node:22-alpine

WORKDIR /app

# 支持苹果 iPhone .HEIC/.HEIF 照片自动无损转 JPG 预览与入库（x86_64 与 ARM64 飞牛 NAS 均支持）
RUN apk add --no-cache libheif-tools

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
