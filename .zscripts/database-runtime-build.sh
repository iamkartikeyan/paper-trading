#!/bin/bash

set -euo pipefail

PROJECT_DIR="${PROJECT_DIR:-/home/z/my-project}"
BUILD_DIR="${BUILD_DIR:?BUILD_DIR is required}"
SOURCE_DB_DIR="$PROJECT_DIR/db"
SOURCE_DB_PATH="$SOURCE_DB_DIR/custom.db"
TARGET_DB_DIR="$BUILD_DIR/db"
TARGET_DB_PATH="$TARGET_DB_DIR/custom.db"

mkdir -p "$TARGET_DB_DIR"

if [ -f "$SOURCE_DB_PATH" ]; then
    echo "🗄️  复制 Preview 数据库到构建产物..."
    cp -a "$SOURCE_DB_DIR/." "$TARGET_DB_DIR/"
    # 打包卫生：pglite-embedded.quarantine* 是嵌入式 PGlite 崩溃后的取证残留，
    # 不应进入部署产物（白白增大包体）。
    rm -rf "$TARGET_DB_DIR"/pglite-embedded.quarantine* 2>/dev/null
else
    echo "ℹ️  未找到 Preview 数据库 db/custom.db，将初始化空的生产数据库"
fi

echo "🗄️  同步构建产物中的数据库结构..."
(
    cd "$PROJECT_DIR"
    # canonical env：schema.prisma 是 postgresql provider 且要求 DATABASE_URL 与
    # DIRECT_URL 同时存在。旧的 file: SQLite URL（平台注入/.env 遗留）对该
    # provider 非法，曾让整个 deploy build 在此 abort（P1012: DIRECT_URL not
    # found → set -e 退出 → 包里没有 start.sh/Caddyfile/tar.gz）。
    # scripts/stack-env.sh 是唯一权威来源（dev.sh/watchdog 同款）。
    set -a
    [ -f "$PROJECT_DIR/scripts/stack-env.sh" ] && source "$PROJECT_DIR/scripts/stack-env.sh"
    set +a
    # best-effort：连不上 DB 也绝不 abort 构建——运行时 instrumentation
    # (ensureEmbeddedDb) 会在启动时自建 PGlite 并应用 schema+seed。
    bun run db:push || echo "[build] db:push skipped — runtime instrumentation will apply schema+seed"
)

if [ ! -f "$TARGET_DB_PATH" ]; then
    echo "❌ 数据库初始化命令执行成功，但未生成 $TARGET_DB_PATH"
    exit 1
fi

echo "✅ 构建产物数据库已准备完成"
ls -lah "$TARGET_DB_DIR"
