# 前端构建阶段：锁定 pnpm 版本并纳入单源设计令牌目录
FROM node:22-alpine AS web-build
WORKDIR /src
RUN corepack enable && corepack prepare pnpm@11.23.0 --activate
COPY .ui-design/tokens/ /src/.ui-design/tokens/
COPY web/package.json web/pnpm-lock.yaml web/pnpm-workspace.yaml ./web/
RUN cd web && pnpm install --frozen-lockfile
COPY web/ ./web/
RUN cd web && pnpm build

# 后端静态编译阶段
FROM golang:1.26-alpine AS server-build
WORKDIR /src/server
COPY server/go.mod server/go.sum ./
RUN go mod download
COPY server/ ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/dinglin ./cmd/dinglin

# 运行镜像：非 root 运行，单二进制与静态 Web 产物自包含
FROM alpine:3.22
RUN apk add --no-cache ca-certificates tzdata \
 && adduser -D -u 10001 -h /app dinglin \
 && mkdir -p /data && chown dinglin:dinglin /data

WORKDIR /app
COPY --from=server-build /out/dinglin /app/dinglin
COPY --from=web-build /src/web/dist /app/web

ENV DINGLIN_ADDR=:8080 \
    DINGLIN_DB_PATH=/data/dinglin.db \
    DINGLIN_WEB_DIST_DIR=/app/web

USER dinglin
EXPOSE 8080
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
  CMD wget -q -O- http://127.0.0.1:8080/healthz >/dev/null || exit 1
ENTRYPOINT ["/app/dinglin", "serve"]
