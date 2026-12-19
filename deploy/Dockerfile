# syntax=docker/dockerfile:1
# Build on the target architecture. Linux/amd64 is the validated release target.

ARG ALPINE_VERSION=3.24
ARG SQLITE=system

FROM node:22-bookworm-slim AS fe-builder
ARG APP_VERSION=v1.0.0
WORKDIR /web
RUN corepack enable && corepack prepare pnpm@10.34.10 --activate
COPY web/package.json web/pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY web/ ./
RUN VITE_APP_VERSION="$APP_VERSION" pnpm build

FROM golang:1.27.5-alpine${ALPINE_VERSION} AS be-builder
ARG APP_VERSION=v1.0.0
ARG SQLITE
ARG TARGETOS
ARG TARGETARCH
RUN apk add --no-cache python3 patch \
    && case "$SQLITE" in \
        purego) ;; \
        native) apk add --no-cache build-base ;; \
        system) apk add --no-cache build-base sqlite-dev ;; \
        *) echo "Unsupported SQLITE variant: $SQLITE" >&2; exit 1 ;; \
    esac
WORKDIR /src
COPY go.mod go.sum ./
RUN --mount=type=cache,id=filecodeboxr-go-mod,target=/go/pkg/mod,sharing=locked \
    go mod download
COPY . .
COPY --from=fe-builder /web/dist ./web/dist
# Invalidate cached C objects when the compiler, musl or SQLite packages change.
RUN --mount=type=cache,id=filecodeboxr-go-mod,target=/go/pkg/mod,sharing=locked \
    --mount=type=cache,id=filecodeboxr-go-build-${TARGETOS}-${TARGETARCH}-${SQLITE},target=/root/.cache/go-build,sharing=locked \
    build_packages="$(apk info -v | sort | sha256sum)" \
    && GOCACHE="/root/.cache/go-build/${build_packages%% *}" \
       python3 scripts/build_go.py --sqlite "$SQLITE" --goos "$TARGETOS" --goarch "$TARGETARCH" \
         --ldflags="-s -w -X filecodebox/internal/api/handler/common.AppVersion=${APP_VERSION}" \
         build -o /filecodebox ./cmd/server/

# All variants contain Local, S3, WebDAV and OneDrive. Native builds use musl.
FROM alpine:${ALPINE_VERSION} AS final
ARG SQLITE
RUN apk add --no-cache ca-certificates tzdata \
    && case "$SQLITE" in \
        purego|native) ;; \
        system) apk add --no-cache sqlite-libs ;; \
        *) echo "Unsupported SQLITE variant: $SQLITE" >&2; exit 1 ;; \
    esac
ENV TZ=Asia/Shanghai
WORKDIR /app
COPY --from=be-builder /filecodebox /app/filecodebox
COPY --from=be-builder /filecodebox.build.json /app/filecodebox.build.json
COPY configs/config.example.yaml /app/configs/config.example.yaml
COPY configs/config.example.yaml /app/configs/config.yaml
RUN mkdir -p /app/data
VOLUME ["/app/data", "/app/configs"]
EXPOSE 12345
ENTRYPOINT ["/app/filecodebox"]
CMD ["-c", "/app/configs/config.yaml"]
