FROM node:20-alpine

WORKDIR /app
ENV NODE_ENV=production

# Dependencias primero (mejor cache de capas)
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

COPY src ./src

USER node
EXPOSE 3001

# Comprobación de vida: el puerto de la API responde
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "require('net').connect(3001,'127.0.0.1').on('connect',()=>process.exit(0)).on('error',()=>process.exit(1))"

CMD ["node", "src/server.js"]
