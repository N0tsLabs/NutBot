# 坚果助手服务器：运行时零依赖，只需要 Node。
# 构建：docker build -f deploy/Dockerfile -t n0tsbot .
# 运行：docker run -d --name n0ts -p 17890:17890 \
#         -e N0TS_SERVER_PASSWORD='你的长密码' \
#         -e N0TS_PUBLIC_URL='https://bot.example.com' \
#         -v n0ts-data:/data n0tsbot

FROM node:22-alpine

WORKDIR /app

# 只要运行需要的东西：没有 npm install，没有构建步骤。
COPY package.json ./
COPY bin ./bin
COPY src ./src
COPY assets ./assets

ENV N0TS_HOME=/data \
    N0TS_LOG_LEVEL=info

VOLUME ["/data"]
EXPOSE 17890

ENTRYPOINT ["node", "bin/n0ts.js", "server", "--host", "0.0.0.0", "--port", "17890"]
