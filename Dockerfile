# Anmeldeseite Infoabend auf dem eigenen Server (Coolify) – siehe README „Umzug auf Coolify“
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3000 DATA_DIR=/data TZ=Europe/Berlin
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY . .
# Anmeldungen liegen hier – in Coolify als „Persistent Storage“ auf /data einbinden!
RUN mkdir -p /data && chown node:node /data
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD wget -qO- http://127.0.0.1:3000/api/status >/dev/null || exit 1
USER node
CMD ["node", "server.mjs"]
