FROM node:22-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && npm prune --omit=dev && mkdir /data && chown node /data
ENV HOST=0.0.0.0 DB_FILE=/data/rescue.db
USER node
EXPOSE 3000
CMD ["node", "--experimental-sqlite", "server/index.js"]
