# ゆくえのサーバー（HTTP：/healthz・/mcp・/api/chat・/api/draft）。
# リポジトリの yukue フォルダーを文脈にして作る（data と shared も入れるため）：
#   docker build -f yukue/server/Dockerfile -t yukue-server yukue
#   docker run --rm -p 8080:8080 -e ANTHROPIC_API_KEY=... -e YUKUE_ALLOWED_ORIGINS=https://... yukue-server
# 入れないファイルは Dockerfile.dockerignore にある。
FROM node:24-slim

ENV NODE_ENV=production
WORKDIR /app

# 依存（実行に要るものだけ）
COPY server/package.json server/package-lock.json ./server/
RUN cd server && npm ci --omit=dev && npm cache clean --force

# TypeScript のまま Node で動かす（型の除去は Node が行う）
COPY shared ./shared
COPY server/src ./server/src
# 作ったときのデータを入れる。新しいデータに替えるときは、作り直すか、YUKUE_DATA_DIR にフォルダーをつなぐ
COPY data ./data

ENV HOST=0.0.0.0 \
    PORT=8080 \
    YUKUE_DATA_DIR=/app/data

# 管理者の権限では動かさない（node はこのイメージに用意されている一般の利用者）
USER node
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 8080) + '/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["node", "server/src/main.ts"]
