FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig*.json NOTICE ./
COPY src ./src
COPY web ./web
COPY docs/assets/social.jpg ./docs/assets/social.jpg
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production UTS_HOST=0.0.0.0 UTS_DB=/data/workspace.sqlite
RUN mkdir /data && chown node:node /data
COPY --from=build /app/dist ./dist
COPY --from=build /app/node_modules ./node_modules
COPY package.json LICENSE NOTICE ./
USER node
EXPOSE 8787
CMD ["node","dist/server.js"]
