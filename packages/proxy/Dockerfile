FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json ./
COPY packages/proxy/package.json ./packages/proxy/
COPY packages/inspector-ui/package.json ./packages/inspector-ui/
COPY packages/demo-app/package.json ./packages/demo-app/

RUN npm install --workspaces --include-workspace-root

COPY packages/proxy ./packages/proxy
COPY packages/inspector-ui ./packages/inspector-ui
COPY packages/demo-app ./packages/demo-app

RUN npm run build:ui && npm run build:demo && npm run build:proxy

FROM node:22-alpine
WORKDIR /app

COPY --from=builder /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/proxy/package.json ./packages/proxy/
COPY --from=builder /app/packages/proxy/dist ./packages/proxy/dist
COPY --from=builder /app/packages/inspector-ui/dist ./packages/inspector-ui/dist
COPY --from=builder /app/packages/demo-app/dist ./packages/demo-app/dist

EXPOSE 4100
ENV PORT=4100
ENV UPSTREAM_URL=http://flagsmith:8000

CMD ["node", "packages/proxy/dist/cli.js", "start"]
