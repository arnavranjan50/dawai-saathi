FROM node:22-slim

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund || npm install --no-audit --no-fund

COPY index.html vite.config.js capacitor.config.json ./
COPY public ./public
COPY src ./src
COPY server ./server

RUN npm run build

ENV NODE_ENV=production
ENV PORT=3000
ENV CI=true

EXPOSE 3000

CMD ["node", "server/index.js"]
