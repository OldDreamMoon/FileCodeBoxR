.PHONY: all build build-server build-web check-build dev clean \
        upstream-check upstream-sync-fe upstream-log-be upstream-diff-be

BINARY_NAME=filecodebox
BIN_DIR=bin
SQLITE ?= purego
BUILD_OPTIONS ?=

all: build

# 本地构建（含前端打包）
build: build-web build-server

# 单独构建前端
build-web:
	@echo "==> 构建前端应用 (Vue 3)..."
	cd web && corepack pnpm install --frozen-lockfile && corepack pnpm build

# 四种存储驱动；本地构建 Linux x86_64，SQLITE=native/system 显式启用 CGO。
build-server:
	@echo "==> 编译 Go 服务端..."
	mkdir -p $(BIN_DIR)
	python3 scripts/build_go.py --sqlite $(SQLITE) $(BUILD_OPTIONS) build -o $(BIN_DIR)/$(BINARY_NAME)-linux-amd64 ./cmd/server/

check-build:
	python3 scripts/build_go.py --sqlite $(SQLITE) $(BUILD_OPTIONS) vet ./...

# 本地快捷运行提示
dev:
	@echo "请先执行 make build，然后运行 ./$(BIN_DIR)/$(BINARY_NAME)-linux-amd64 -c configs/config.yaml；前端开发请进入 web/ 执行 corepack pnpm dev。"

# 清理可重新生成的构建产物
clean:
	rm -rf -- "$(BIN_DIR)" web/dist scripts/__pycache__
	rm -f -- web/dist.zip

# -------------------------------------------------------------
# 上游追新与同步指令 (基线: v2.7.1)
# -------------------------------------------------------------

# 检查前端与后端上游是否有新版本/提交
upstream-check:
	./scripts/check_upstream.sh check

# 一键拉取并合并前端上游代码 (Git Subtree)
upstream-sync-fe:
	./scripts/check_upstream.sh sync-fe

# 查看后端上游在基线 v2.7.1 之后的提交列表
upstream-log-be:
	./scripts/check_upstream.sh log-be

# 查看后端上游在基线 v2.7.1 之后的代码变动统计
upstream-diff-be:
	./scripts/check_upstream.sh diff-be

# 可选的本地开发扩展目标（不随公开发布导出）
-include Makefile.local
