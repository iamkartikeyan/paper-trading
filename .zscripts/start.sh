#!/bin/sh

set -e

# 获取脚本所在目录
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
BUILD_DIR="$SCRIPT_DIR"

# 存储所有子进程的 PID
pids=""

# 清理函数：优雅关闭所有服务
cleanup() {
    echo ""
    echo "🛑 正在关闭所有服务..."
    
    # 发送 SIGTERM 信号给所有子进程
    for pid in $pids; do
        if kill -0 "$pid" 2>/dev/null; then
            service_name=$(ps -p "$pid" -o comm= 2>/dev/null || echo "unknown")
            echo "   关闭进程 $pid ($service_name)..."
            kill -TERM "$pid" 2>/dev/null
        fi
    done
    
    # 等待所有进程退出（最多等待 5 秒）
    sleep 1
    for pid in $pids; do
        if kill -0 "$pid" 2>/dev/null; then
            # 如果还在运行，等待最多 4 秒
            timeout=4
            while [ $timeout -gt 0 ] && kill -0 "$pid" 2>/dev/null; do
                sleep 1
                timeout=$((timeout - 1))
            done
            # 如果仍然在运行，强制关闭
            if kill -0 "$pid" 2>/dev/null; then
                echo "   强制关闭进程 $pid..."
                kill -KILL "$pid" 2>/dev/null
            fi
        fi
    done
    
    echo "✅ 所有服务已关闭"
    exit 0
}

echo "🚀 开始启动所有服务..."
echo ""

# 切换到构建目录
cd "$BUILD_DIR" || exit 1

ls -lah

DEFAULT_PACKAGED_DB_PATH="/app/db/custom.db"
# PostgreSQL（嵌入式 PGlite）——本项目 prisma schema 是 provider="postgresql"
# 且 directUrl=env("DIRECT_URL")，旧的 file: SQLite 默认值会让 PrismaClient
# 启动即抛错（URL must start with postgresql://）。若 5439 尚未就绪，
# instrumentation.ts → ensureEmbeddedDb() 会自建嵌入式 wire server 并重写这组
# 环境变量；这里的默认值只负责避开非法的 file: URL。
DEFAULT_PACKAGED_DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5439/postgres?pgbouncer=true&connection_limit=20"
DEFAULT_PACKAGED_DIRECT_URL="postgresql://postgres:postgres@127.0.0.1:5439/postgres"

# Python 依赖在构建阶段安装进部署产物，不复用 Sandbox 的 /home/z/.venv。
# Next.js 及其启动的子进程都会继承这组路径。
if [ -d "/app/python-runtime/site-packages" ]; then
    export PYTHONPATH="/app/python-runtime/site-packages:/app/next-service-dist${PYTHONPATH:+:$PYTHONPATH}"
    export PATH="/app/python-runtime/site-packages/bin:$PATH"
    export PYTHONDONTWRITEBYTECODE=1
    export PYTHONUNBUFFERED=1
    echo "🐍 已启用部署包内 Python runtime: $(python --version 2>&1)"
fi

# 启动 Next.js 服务器
if [ -f "./next-service-dist/server.js" ]; then
    echo "🚀 启动 Next.js 服务器..."
    cd next-service-dist/ || exit 1
    
    # 设置环境变量
    export NODE_ENV=production
    export PORT="${PORT:-3000}"
    export HOSTNAME="${HOSTNAME:-0.0.0.0}"
    # Unconditional override: platform injects file: URLs which are invalid for
    # this app's postgresql Prisma provider. Runtime instrumentation self-hosts
    # PGlite on 5439 and rewrites these env vars if needed.
    export DATABASE_URL="$DEFAULT_PACKAGED_DATABASE_URL"
    export DIRECT_URL="$DEFAULT_PACKAGED_DIRECT_URL"
    # Writable data dir for embedded PGlite - the FC /app layer may deny writes
    # (EPERM "operation not permitted"), /tmp is always writable.
    export EMBEDDED_DB_DATA_DIR="${EMBEDDED_DB_DATA_DIR:-/tmp/tradesim-pglite}"

    # 打包数据库文件仅作参考（真正的嵌入式数据随 next-service-dist/db 提供）。
    # 缺失不再致命：运行时 instrumentation 会自建嵌入式 PGlite 并应用 schema+seed。
    if [ -f "$DEFAULT_PACKAGED_DB_PATH" ]; then
        echo "🗄️  打包数据库文件存在: $DEFAULT_PACKAGED_DB_PATH"
    else
        echo "⚠️  未找到打包数据库文件 $DEFAULT_PACKAGED_DB_PATH — 继续启动（运行时自建嵌入式 PGlite）"
    fi
    echo "🗄️  DATABASE_URL=$DATABASE_URL"
    echo "🗄️  DIRECT_URL=$DIRECT_URL"
    
    # 后台启动 Next.js
    bun server.js &
    NEXT_PID=$!
    pids="$NEXT_PID"
    
    # 进程存活检查 + HTTP 就绪等待（嵌入式 PGlite 初始化可能需要数十秒）
    # 关键：绝不在此处 exit 1 —— 必须让脚本走到 exec caddy，容器才能存活。
    sleep 1
    if ! kill -0 "$NEXT_PID" 2>/dev/null; then
        echo "⚠️ Next.js 进程 1 秒内退出 — 重启一次（数据目录: $EMBEDDED_DB_DATA_DIR）"
        bun server.js &
        NEXT_PID=$!
        pids="$NEXT_PID"
        sleep 1
    fi
    NEXT_HTTP_READY=0
    ATTEMPT=0
    while [ $ATTEMPT -lt 15 ]; do
        ATTEMPT=$((ATTEMPT + 1))
        if ! kill -0 "$NEXT_PID" 2>/dev/null; then
            echo "❌ Next.js 进程已退出（第 $ATTEMPT 次检查）— 继续启动其余服务"
            break
        fi
        if curl -s -o /dev/null --max-time 2 "http://127.0.0.1:${PORT}/" 2>/dev/null; then
            NEXT_HTTP_READY=1
            break
        fi
        echo "⏳ Next.js 尚未就绪（第 $ATTEMPT/15 次检查）"
        sleep 4
    done
    if [ "$NEXT_HTTP_READY" = "1" ]; then
        echo "✅ Next.js 服务器已就绪 (PID: $NEXT_PID, Port: $PORT)"
    else
        echo "⚠️ Next.js 未在等待窗口内就绪 — 继续启动其余服务（Caddy 将代理 :3000）"
    fi
    
    cd ../
else
    echo "⚠️  未找到 Next.js 服务器文件: ./next-service-dist/server.js"
fi

# 启动 mini-services
if [ -f "./mini-services-start.sh" ]; then
    echo "🚀 启动 mini-services..."
    
    # 运行启动脚本（从根目录运行，脚本内部会处理 mini-services-dist 目录）
    sh ./mini-services-start.sh &
    MINI_PID=$!
    pids="$pids $MINI_PID"
    
    # 等待一小段时间检查进程是否成功启动
    sleep 1
    if ! kill -0 "$MINI_PID" 2>/dev/null; then
        echo "⚠️  mini-services 可能启动失败，但继续运行..."
    else
        echo "✅ mini-services 已启动 (PID: $MINI_PID)"
    fi
elif [ -d "./mini-services-dist" ]; then
    echo "⚠️  未找到 mini-services 启动脚本，但目录存在"
else
    echo "ℹ️  mini-services 目录不存在，跳过"
fi

# 启动 Caddy（如果存在 Caddyfile）
echo "🚀 启动 Caddy..."

# Caddy 作为前台进程运行（主进程）
echo "✅ Caddy 已启动（前台运行）"
echo ""
echo "🎉 所有服务已启动！"
echo ""
echo "💡 按 Ctrl+C 停止所有服务"
echo ""

# Caddy 作为主进程运行
exec caddy run --config Caddyfile --adapter caddyfile
