#!/bin/bash

set -euo pipefail

PROJECT_DIR="${PROJECT_DIR:-/home/z/my-project}"
BUILD_DIR="${BUILD_DIR:?BUILD_DIR is required}"
SOURCE_DB_DIR="$PROJECT_DIR/db"
SOURCE_DB_PATH="$SOURCE_DB_DIR/custom.db"
TARGET_DB_DIR="$BUILD_DIR/db"
TARGET_DB_PATH="$TARGET_DB_DIR/custom.db"

mkdir -p "$TARGET_DB_DIR"

# FC 冷启动健康窗口只有 120s。db/pglite-embedded / db/pglite-data 是构建时从
# 「正在写入」的 dev 数据库热拷贝出来的脏快照（实测 126MB+），整目录打进部署包
# 后，FC 容器冷启动必须先做 WAL/事务恢复才能就绪，极易拖过健康检查超时
# → 线上 "problem deploying" 的主因。因此只携带极小的 legacy custom.db
# （≈6.6MB，运行期已无代码读取——provider 已是 postgresql，仅保留它让下方
# 的打包卫兵继续生效），排除一切运行期数据目录。
# 安全性依据 src/lib/server/embedded-db.ts boot()：对缺失的 db/pglite-embedded
# 会自动 mkdirSync(recursive) + 全新 PGlite 初始化 + 应用打包内 SCHEMA_SQL +
# seed demo/admin 账号（秒级完成），无需预置任何数据目录。
if [ -f "$SOURCE_DB_PATH" ]; then
    echo "🗄️  复制 legacy custom.db 到构建产物（运行期数据目录一律排除）..."
    cp -a "$SOURCE_DB_PATH" "$TARGET_DB_PATH"
else
    echo "ℹ️  未找到 Preview 数据库 db/custom.db，将初始化空的生产数据库"
fi
# 保险：TARGET 内不应存在任何运行期数据目录（旧构建残留/误拷贝时清除）。
rm -rf "$TARGET_DB_DIR"/pglite-embedded "$TARGET_DB_DIR"/pglite-data \
       "$TARGET_DB_DIR"/pglite-embedded.quarantine* 2>/dev/null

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
