# Imagen de la API de ShipNow.
#   docker build -t shipnow-api .
#   docker run -d --name shipnow-api -p 8080:8080 --env-file .env.production shipnow-api

# ---------- Etapa 1: dependencias ----------
# Node 22 LTS sobre Alpine: imagen base oficial y liviana (package.json pide Node >= 20).
FROM node:22-alpine AS deps

WORKDIR /app

# Solo los manifiestos: mientras no cambien las dependencias, Docker reutiliza esta capa y no
# reinstala nada al cambiar el código. npm ci instala exactamente lo del package-lock.json, sin las
# devDependencies (Mocha, Chai, Supertest). La caché de npm queda en esta etapa, que se descarta.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# ---------- Etapa 2: imagen final ----------
FROM node:22-alpine

# Producción por defecto. PORT es el puerto interno del contenedor; desde afuera se elige con -p.
# MONGODB_URI no tiene valor por defecto: sin ella la app no arranca (falla con un mensaje claro).
ENV NODE_ENV=production \
    PORT=8080 \
    NPM_CONFIG_UPDATE_NOTIFIER=false

WORKDIR /app

# package.json: lo usan npm start y Swagger (la versión de la API).
COPY package.json ./
COPY --from=deps /app/node_modules ./node_modules

# El código de la app. Solo src/: tests, logs, uploads, .env y demás quedan afuera (ver .dockerignore).
COPY src ./src

# Carpetas donde la app escribe en tiempo de ejecución, del usuario sin privilegios que la ejecuta.
# Para conservarlas al recrear el contenedor se montan como volúmenes (-v). Con un bind mount, la
# carpeta del host reemplaza a esta y tiene que ser escribible por el usuario node (UID 1000).
RUN mkdir -p logs uploads && chown node:node logs uploads

# La imagen oficial de Node trae el usuario "node": la app no corre como root.
USER node

# Toma el valor de ENV PORT: el puerto por defecto se define en un solo lugar.
EXPOSE $PORT

# Docker marca el contenedor como unhealthy si /api/health no responde 200
# (por ejemplo, si la API perdió la conexión con MongoDB). Usa el wget de busybox, que ya viene en
# Alpine: no levanta un proceso de Node en cada control. PORT se lee al ejecutarse el control.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -q --spider "http://127.0.0.1:$PORT/api/health" || exit 1

# Mismo script que en local (npm start → node src/server.js).
CMD ["npm", "start"]
