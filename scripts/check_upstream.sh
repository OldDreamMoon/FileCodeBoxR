#!/usr/bin/env bash
# ==============================================================================
# FileCodeBoxR 上游追新与同步检测工具
# 当前基线版本: v2.7.1
# 前端上游: https://github.com/vastsa/FileCodeBoxFronted.git (Git Subtree: web/)
# 后端上游: https://github.com/vastsa/FileCodeBox.git (Git Remote: upstream-be)
# ==============================================================================

set -euo pipefail

BASELINE_TAG="v2.7.1"
UPSTREAM_FE_REMOTE="upstream-fe"
UPSTREAM_BE_REMOTE="upstream-be"

usage() {
    echo "用法: $0 [命令]"
    echo ""
    echo "可用命令:"
    echo "  check         检测前端与后端上游是否有新版本/提交 (默认)"
    echo "  sync-fe       一键将前端上游最新代码合并拉取到 web/ 目录 (Git Subtree Pull)"
    echo "  log-be        查看后端上游自基线 ($BASELINE_TAG) 以来的所有更新提交日志"
    echo "  diff-be       查看后端上游自基线 ($BASELINE_TAG) 以来的代码变动统计或详情"
    echo "  fetch         静默拉取远端上游分支与标签"
    echo ""
    echo "示例:"
    echo "  $0 check"
    echo "  $0 sync-fe"
    echo "  $0 log-be"
    echo "  $0 diff-be apps/base/views.py"
    exit 1
}

COMMAND="${1:-check}"
TARGET_PATH="${2:-}"

# 确保配置了 remote
ensure_remotes() {
    if ! git remote get-url "$UPSTREAM_FE_REMOTE" >/dev/null 2>&1; then
        git remote add "$UPSTREAM_FE_REMOTE" https://github.com/vastsa/FileCodeBoxFronted.git
    fi
    if ! git remote get-url "$UPSTREAM_BE_REMOTE" >/dev/null 2>&1; then
        git remote add "$UPSTREAM_BE_REMOTE" https://github.com/vastsa/FileCodeBox.git
    fi
}

do_fetch() {
    echo "[*] 正在拉取前端与后端上游最新分支与标签..."
    git fetch "$UPSTREAM_FE_REMOTE" main --quiet
    git fetch "$UPSTREAM_BE_REMOTE" --tags master --quiet
}

ensure_remotes

case "$COMMAND" in
    fetch)
        do_fetch
        echo "[+] 拉取完成"
        ;;

    check)
        do_fetch
        echo ""
        echo "=========================================================="
        echo " 1. 后端 (Python 原版) 追新检测 (当前基线: $BASELINE_TAG)"
        echo "=========================================================="
        LATEST_BE_TAG=$(git tag -l "v*" --sort=-v:refname | head -n 1)
        echo "[-] 本地已知最新后端标签: $LATEST_BE_TAG"
        
        NEW_BE_COMMITS=$(git rev-list "$BASELINE_TAG..$UPSTREAM_BE_REMOTE/master" --count 2>/dev/null || echo 0)
        if [ "$NEW_BE_COMMITS" -gt 0 ]; then
            echo "[!] 发现后端上游在 $BASELINE_TAG 之后有 $NEW_BE_COMMITS 个新提交！"
            echo "    可通过 '$0 log-be' 查看提交清单并选择性移植到 Go。"
        else
            echo "[+] 后端当前与上游 master (基线 $BASELINE_TAG) 保持同步，无未处理的新提交。"
        fi

        echo ""
        echo "=========================================================="
        echo " 2. 前端 (Vue 3) 追新检测 (Git Subtree: web/)"
        echo "=========================================================="
        LATEST_FE_COMMIT=$(git rev-parse "$UPSTREAM_FE_REMOTE/main")
        echo "[-] 前端上游最新 Commit: ${LATEST_FE_COMMIT:0:7}"
        
        # 寻找最近一次针对 web/ 的 subtree merge commit
        LAST_SUBTREE_MERGE=$(git log --grep="Squashed 'web/' content from commit" -n 1 --format="%B" | grep -oE "from commit [0-9a-f]+" | cut -d' ' -f3 || true)
        if [ -n "$LAST_SUBTREE_MERGE" ]; then
            echo "[-] 本地 Subtree 基准 Commit: ${LAST_SUBTREE_MERGE:0:7}"
            if [ "${LATEST_FE_COMMIT:0:7}" != "${LAST_SUBTREE_MERGE:0:7}" ]; then
                FE_COMMITS_AHEAD=$(git rev-list "$LAST_SUBTREE_MERGE..$UPSTREAM_FE_REMOTE/main" --count 2>/dev/null || echo "未知")
                echo "[!] 发现前端上游有 $FE_COMMITS_AHEAD 个新提交未合并！"
                echo "    可通过 '$0 sync-fe' 一键合并到当前工程。"
            else
                echo "[+] 前端代码已为上游最新状态。"
            fi
        else
            echo "[*] 前端 Subtree 已就绪，可通过 '$0 sync-fe' 进行同步。"
        fi
        echo "=========================================================="
        ;;

    sync-fe)
        ensure_remotes
        echo "[*] 正在通过 Git Subtree 拉取并合并前端上游代码到 web/ ..."
        git subtree pull --prefix=web "$UPSTREAM_FE_REMOTE" main --squash -m "chore(web): sync upstream frontend $(date '+%Y-%m-%d')"
        echo "[+] 前端上游代码同步完成！"
        ;;

    log-be)
        do_fetch
        echo "[*] 后端上游自 $BASELINE_TAG 以来的提交记录:"
        git log "$BASELINE_TAG..$UPSTREAM_BE_REMOTE/master" --pretty=format:"%h - %an, %ar : %s"
        echo ""
        ;;

    diff-be)
        do_fetch
        if [ -n "$TARGET_PATH" ]; then
            echo "[*] 对比文件 $TARGET_PATH 在 $BASELINE_TAG 与上游 master 的差异:"
            git diff "$BASELINE_TAG..$UPSTREAM_BE_REMOTE/master" -- "$TARGET_PATH"
        else
            echo "[*] 后端上游自 $BASELINE_TAG 以来改动的文件统计:"
            git diff --stat "$BASELINE_TAG..$UPSTREAM_BE_REMOTE/master"
            echo ""
            echo "提示: 可传入具体文件路径查看代码级 diff，如: $0 diff-be apps/base/views.py"
        fi
        ;;

    *)
        usage
        ;;
esac

