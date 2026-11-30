# ShipNow API

API REST de ShipNow para la gestión de **productos**, **usuarios** (clientes y repartidores), **pedidos** y **entregas**, con arquitectura por capas (**Router → Controller → Service → Repository → Model**), configuración de entorno centralizada, un **módulo de mocking** para generar y cargar datos de prueba, una **capa centralizada de manejo de errores**, **logging con Winston**, **documentación interactiva con Swagger**, una **suite de tests funcionales** con Mocha, Chai y Supertest y **carga de documentos y comprobantes con Multer**, lista para producción con **health check, configuración validada por entorno y Docker**.

> Pre-entregas Módulo 1 (arquitectura por capas), Módulo 2 (mocking y carga de datos), Módulo 3 (manejo profesional de errores), Módulo 4 (logging y monitoreo básico), Módulo 5 (documentación de API con Swagger), Módulo 6 (testing funcional con Mocha, Chai y Supertest), Módulo 7 (carga de archivos, documentos y comprobantes) y Módulo 8 (performance, escalabilidad y Docker) — Backend III (Coderhouse).

- [Cómo correrlo localmente](#cómo-correrlo-localmente)
- [Producción y Docker](#producción-y-docker)
- [Documentación de la API (Swagger)](#documentación-de-la-api-swagger)
- [Manejo de errores](#manejo-de-errores)
- [Logging](#logging)
- [Módulo de mocking — `/api/mocks`](#módulo-de-mocking--apimocks)
- [Carga de archivos](#carga-de-archivos)
- [Endpoints](#endpoints)
- [Testing](#testing)
- [Constantes](#constantes)

## Stack

- Node.js ≥ 20 (ES Modules)
- Express 5
- MongoDB + Mongoose
- dotenv
- bcryptjs (hash de contraseñas)
- @faker-js/faker (datos simulados, locale español)
- winston + winston-daily-rotate-file (logging con rotación de archivos)
- swagger-jsdoc + swagger-ui-express (documentación OpenAPI 3 interactiva)
- multer (carga de archivos `multipart/form-data`)
- Mocha + Chai + Supertest (tests funcionales, solo en desarrollo)
- Docker + Docker Compose (imagen `node:22-alpine`)

## Cómo correrlo localmente

1. **Clonar e instalar dependencias**

   ```bash
   git clone https://github.com/romanferrero/coderhouse-backend3.git
   cd coderhouse-backend3
   npm install
   ```

2. **Configurar variables de entorno**: copiar `.env.example` a `.env` y completar los valores.

   ```bash
   cp .env.example .env
   ```

   | Variable      | Descripción                                   | Ejemplo                                |
   | ------------- | --------------------------------------------- | -------------------------------------- |
   | `PORT`        | Puerto del servidor HTTP (1–65535)            | `8080`                                 |
   | `MONGODB_URI` | URI de conexión a MongoDB                     | `mongodb://localhost:27017/shipnow`    |
   | `NODE_ENV`    | Entorno: `development`, `production` o `test` | `development`                          |

   Las tres son obligatorias. Las opcionales (`LOG_LEVEL`, `PUBLIC_URL`, `SWAGGER_ENABLED`) y los archivos de cada entorno están en [Variables de entorno](#variables-de-entorno).

3. **Levantar el servidor**

   ```bash
   npm run dev    # con recarga automática (node --watch)
   npm start      # modo normal
   ```

   Verificar con `GET http://localhost:8080/api/health`.

4. **Abrir la documentación**: [http://localhost:8080/api/docs](http://localhost:8080/api/docs) (ver [Documentación de la API](#documentación-de-la-api-swagger)).

### Si falta una variable

La app **no arranca** si falta o es inválida alguna variable crítica, y lo registra como `fatal` (consola y `logs/error.log`) con el stack del error en las líneas siguientes. Por ejemplo, con `MONGODB_URI` vacía:

```
2026-10-14 18:25:30 [fatal]   No se pudo iniciar la aplicación: [config] Faltan variables de entorno obligatorias: MONGODB_URI. Revisá tu archivo .env (podés tomar .env.example como referencia) o las variables que le pasás al contenedor.
Error: [config] Faltan variables de entorno obligatorias: MONGODB_URI. Revisá tu archivo .env (podés tomar .env.example como referencia) o las variables que le pasás al contenedor.
    at fail (file:///.../src/config/env.config.js:21:9)
    at validateEnv (file:///.../src/config/env.config.js:48:5)
    ...
```

## Producción y Docker

Resumen de cómo se prepara ShipNow para ejecutarse fuera de la máquina de desarrollo: variables por entorno validadas al arrancar, health check, optimizaciones de performance, criterio sobre los endpoints internos y la API contenerizada con Docker.

### Variables de entorno

Hay un archivo de variables por entorno. La app elige cuál leer según `NODE_ENV` (`src/config/env.config.js`, el único lugar del código que lee `process.env`), y **dotenv nunca pisa una variable que ya existe**: en Docker las variables llegan con `--env-file` o del entorno, y no hace falta ningún archivo dentro de la imagen.

| Entorno | `NODE_ENV` | Archivo que lee | Plantilla versionada |
| ------- | ---------- | --------------- | -------------------- |
| Desarrollo | `development` | `.env` | `.env.example` |
| Testing | `test` (lo fija `tests/setup.js`) | `.env.test` | `.env.test.example` |
| Producción | `production` | `.env.production` (local) o las variables del contenedor | `.env.production.example` |

| Variable | Obligatoria | Descripción | Desarrollo | Producción (Docker) |
| -------- | ----------- | ----------- | ---------- | ------------------- |
| `PORT` | **Sí** | Puerto HTTP (1–65535) | `8080` | `8080` (puerto interno del contenedor) |
| `MONGODB_URI` | **Sí** | URI de MongoDB, el servicio externo de la API. Con credenciales: **nunca se sube** | `mongodb://localhost:27017/shipnow` | `mongodb+srv://…` (Atlas) o `mongodb://host.docker.internal:27017/shipnow` |
| `NODE_ENV` | **Sí** | `development`, `production` o `test` | `development` | `production` (valor por defecto de la imagen) |
| `LOG_LEVEL` | No | Nivel mínimo de logs: `fatal`, `error`, `warning`, `info`, `http` o `debug`. Vacío = el del entorno | vacío (`debug`) | `info` |
| `PUBLIC_URL` | No | URL pública de la API, la que muestra Swagger. Vacío = `http://localhost:<PORT>` | vacío | `https://api.mi-dominio.com` |
| `SWAGGER_ENABLED` | No | `true` / `false`: publica o no `/api/docs`. Vacío = `true` | vacío | `true` |

No hay JWT ni otros secretos: la API todavía no tiene autenticación (ver [Swagger](#documentación-de-la-api-swagger)). El único dato sensible es `MONGODB_URI`, y no está escrito en el código: solo en los archivos `.env*` que no se versionan.

**Validación al arrancar.** Antes de conectar a MongoDB y de abrir el puerto se validan todas las variables. Si falta una obligatoria, o alguna tiene un valor inválido (puerto fuera de rango, entorno desconocido, URI sin `mongodb://`, `LOG_LEVEL` inexistente, `PUBLIC_URL` que no es una URL, `SWAGGER_ENABLED` distinto de `true`/`false`), la app **no arranca**: lo registra como `fatal` con un mensaje que dice qué variable revisar y termina con código 1. Si faltan varias, las informa todas juntas:

```
$ docker run --rm shipnow-api            # sin --env-file: falta MONGODB_URI
2026-11-19 12:27:57 [fatal]   No se pudo iniciar la aplicación: [config] Faltan variables de entorno obligatorias: MONGODB_URI. Revisá tu archivo .env.production (podés tomar .env.production.example como referencia) o las variables que le pasás al contenedor.
```

### Correr la API localmente

Igual que en [Cómo correrlo localmente](#cómo-correrlo-localmente): `cp .env.example .env`, completar los valores, `npm install` y `npm run dev` (o `npm start`). Para probar la configuración de producción sin Docker: `cp .env.production.example .env.production`, completarlo y `NODE_ENV=production npm start` (en PowerShell: `$env:NODE_ENV="production"; npm start`).

### Correr los tests

```bash
cp .env.test.example .env.test
npm install --include=dev
npm test
```

Detalle en [Testing](#testing). Los tests usan su propia base (`shipnow_test`) y su propia carpeta de uploads, y además cubren el comportamiento de producción: `tests/production.test.js` arma la app con las opciones de producción y `tests/config.test.js` valida las variables de entorno.

### Swagger

[http://localhost:8080/api/docs](http://localhost:8080/api/docs) (UI) y `/api/docs.json` (spec), tanto en local como en el contenedor. El servidor que figura en la documentación es `PUBLIC_URL`. Ver [Endpoints internos](#endpoints-internos-en-producción) para qué cambia en producción.

### Health check — `GET /api/health`

```json
{ "status": "ok", "environment": "production", "uptime": 3605, "timestamp": "2026-11-19T15:04:05.123Z", "database": "connected" }
```

| Campo | Qué informa |
| ----- | ----------- |
| `status` | `ok` si la API puede atender requests; `error` si perdió la conexión con MongoDB |
| `environment` | `NODE_ENV` |
| `uptime` | Segundos desde que arrancó el proceso |
| `timestamp` | Hora del servidor (ISO 8601, UTC) |
| `database` | Estado de la conexión con MongoDB: `connected`, `connecting`, `disconnecting` o `disconnected` |

Responde **`200`** si está todo bien y **`503`** si MongoDB no está conectado: así lo puede usar un balanceador o el `HEALTHCHECK` de Docker para saber si mandarle tráfico. Cuando MongoDB vuelve, el driver se reconecta solo y el health check vuelve a `200`. **No expone información sensible**: ni la URI ni el host de la base, ni versiones, ni variables de entorno (lo comprueba `tests/app.test.js`).

### Endpoints internos en producción

| Endpoint | Desarrollo y test | Producción | Por qué |
| -------- | ----------------- | ---------- | ------- |
| `/api/mocks/*` | Disponible | **Deshabilitado** (no se monta: `404 ROUTE_NOT_FOUND`) | Los `POST`/`DELETE` escriben y borran datos de prueba en la base, y los `GET` generan hasta 100 registros por request: son herramientas de desarrollo, no del negocio. Además, los de escritura siguen respondiendo `403 MOCK_SEED_FORBIDDEN` si alguna vez llegan a ejecutarse en producción (segunda barrera) |
| `/api/loggerTest` | Disponible | **Deshabilitado** (`404`) | Escribe a propósito logs de `error` y `fatal`: en producción ensuciaría `error.log` y dispararía falsas alarmas |
| `/api/docs`, `/api/docs.json` | Disponible | **Disponible**, sin las rutas ni los tags de Mocks y Logger. Se puede apagar con `SWAGGER_ENABLED=false` | La documentación es la referencia para quien consume la API y no expone secretos. Muestra solo lo que existe en ese entorno |
| `/api/health` | Disponible | Disponible | Es para monitoreo; no expone datos sensibles |

El criterio vive en un solo lugar: `src/config/env.config.js` define `internalEndpointsEnabled` (`true` salvo con `NODE_ENV=production`) y `swaggerEnabled`, y `createApp()` (`src/app.js`) monta o no las rutas internas (`INTERNAL_ROUTES` en `src/routes/index.js`) y filtra la spec de Swagger con esos mismos prefijos.

### Optimizaciones de performance

| Qué | Cómo |
| --- | ---- |
| **Listados paginados** | `GET /api/users`, `/api/orders`, `/api/deliveries` y `/api/products` devuelven páginas: `limit` por defecto **10** y como máximo **100** (`PAGINATION.MAX_LIMIT`: `?limit=1000` devuelve 100), con filtros por rol, estado, prioridad o categoría. Ninguno devuelve la colección completa |
| **Payloads chicos** | Proyecciones en los repositories: nunca sale el hash de la contraseña, y del cliente o repartidor populado solo van los datos de contacto. Los listados de usuarios y entregas **no incluyen** `documents` / `proofs` (crecen con cada carga): se consultan por entidad con `GET /:uid/documents` y `GET /:did/proofs` |
| **Consultas con índices** | Índices en los campos por los que se filtra y ordena (`createdAt`, `role`, `status`, `priority`, `category`, `customer`, `courier`), además de los únicos (`email`, `code`, `trackingCode`, `order`). Sin ellos, cada página obliga a MongoDB a recorrer y ordenar toda la colección |
| **Consultas eficientes** | `.lean()` en las lecturas (objetos planos, sin documentos de Mongoose), el listado y su `countDocuments` en paralelo (`Promise.all`), y `serverSelectionTimeoutMS` de 5 s para que una base caída falle rápido |
| **Body acotado** | `express.json` y `urlencoded` con límite explícito de **100 KB** (`BODY_LIMIT`): un body mayor responde `413 PAYLOAD_TOO_LARGE` sin procesarse |
| **Carga de archivos acotada** | 5 MB por archivo, 1 archivo por carga, solo PDF/JPG/PNG (validados por extensión, mimetype y primeros bytes), y como máximo **10 archivos por usuario o por entrega** (`MAX_DOCUMENTS_PER_ENTITY`, `409 DOCUMENT_LIMIT_REACHED`) |
| **Logs según el entorno** | En producción el nivel es `info`: no se registra el `debug` ni la línea por request (`http`). Los archivos rotan por tamaño y por fecha y se borran a los 14 días ([Logging](#logging)) |
| **Sin bloquear el Event Loop** | Todo el I/O es asincrónico: MongoDB, el disco (`fs/promises` para guardar, leer la firma, borrar y descargar archivos con streams) y el hash de contraseñas (`bcrypt.hash` asincrónico). Lo único sincrónico es la lectura de los YAML de Swagger, que se hace **una sola vez al arrancar** |
| **Cierre ordenado** | Con `SIGTERM` (lo que manda `docker stop`) o `SIGINT` (Ctrl+C) el servidor deja de aceptar conexiones, termina las requests en curso y cierra MongoDB antes de salir |

### Construir la imagen

```bash
docker build -t shipnow-api .
```

El [`Dockerfile`](Dockerfile):

| Paso | Por qué |
| ---- | ------- |
| `FROM node:22-alpine` (dos etapas) | Imagen oficial de Node LTS, liviana (el proyecto pide Node ≥ 20). La etapa `deps` instala las dependencias y la final copia solo el resultado: la caché de npm y el `package-lock.json` no llegan a la imagen |
| `ENV NODE_ENV=production PORT=8080` | Producción por defecto. `MONGODB_URI` no tiene valor por defecto: hay que pasarla |
| Etapa `deps`: `COPY package.json package-lock.json` + `RUN npm ci --omit=dev` | Instala exactamente las versiones del lock, **sin las devDependencies** (Mocha, Chai, Supertest). Al copiar primero solo los manifiestos, Docker reutiliza esta capa mientras no cambien las dependencias |
| `COPY --from=deps …/node_modules` + `COPY src ./src` | Las dependencias ya instaladas y solo el código de la app |
| `RUN mkdir -p logs uploads && chown node:node …` + `USER node` | La app corre con el usuario sin privilegios de la imagen oficial, no como root, y puede escribir sus logs y uploads |
| `EXPOSE $PORT` | El puerto de la API dentro del contenedor, tomado de `ENV PORT` (`8080`): se define en un solo lugar |
| `HEALTHCHECK` | Docker consulta `/api/health` cada 30 s y marca el contenedor como `healthy` o `unhealthy`. Usa el `wget` de busybox, que ya viene en Alpine, para no levantar un proceso de Node en cada control |
| `CMD ["npm", "start"]` | El mismo script que en local (`node src/server.js`). npm le reenvía a la app el `SIGTERM` de `docker stop` para el cierre ordenado |

### Ejecutar el contenedor

**Opción A — con un archivo de variables (`--env-file`)**, apuntando a un MongoDB propio (Atlas, o el instalado en la máquina):

```bash
cp .env.production.example .env.production   # completar MONGODB_URI
docker run -d --name shipnow-api -p 8080:8080 --env-file .env.production \
  -v shipnow-logs:/app/logs -v shipnow-uploads:/app/uploads shipnow-api
```

- Para usar el MongoDB instalado en la máquina, la URI es `mongodb://host.docker.internal:27017/shipnow`: dentro del contenedor, `localhost` es el propio contenedor.
- En lugar de `--env-file` se pueden pasar las variables una por una (`-e MONGODB_URI=...`) o desde el orquestador o el servicio de hosting.
- Para que la API quede en otro puerto de la máquina se cambia el mapeo, no `PORT`: `-p 3000:8080` → `http://localhost:3000`.
- **Bind mounts**: los ejemplos usan volúmenes con nombre, que heredan el dueño de la carpeta de la imagen. Con una carpeta del host (`-v ./logs:/app/logs`) el dueño es el del host y, en Linux, el usuario `node` (UID 1000) puede no tener permiso de escritura: sin permiso en `logs` la API no arranca (`EACCES`), y sin permiso en `uploads` cada carga responde `500 FILE_UPLOAD_FAILED`. Se resuelve creando las carpetas antes y dándole el dueño correcto:

  ```bash
  mkdir -p logs uploads && sudo chown -R 1000:1000 logs uploads
  ```

**Opción B — con Docker Compose**, que levanta la API y un MongoDB propio sin configurar nada:

```bash
docker compose up -d --build
docker compose logs -f api      # ver los logs
docker compose down             # detener (agregar -v para borrar también los datos y los archivos)
```

[`docker-compose.yml`](docker-compose.yml) define las variables directamente (sin datos sensibles: el MongoDB es interno a la red de Docker y no se publica), espera a que MongoDB esté sano antes de arrancar la API y guarda base, logs y uploads en volúmenes.

**Probar que funciona:**

```bash
curl http://localhost:8080/api/health                 # {"status":"ok","environment":"production",...}
# Swagger UI: abrir http://localhost:8080/api/docs en el navegador
curl -X POST http://localhost:8080/api/products -H "Content-Type: application/json" \
  -d '{"title":"Caja chica","code":"BOX-S","price":1500,"stock":10,"category":"embalaje"}'
curl "http://localhost:8080/api/products?limit=5"
curl http://localhost:8080/api/mocks/users            # 404 ROUTE_NOT_FOUND: endpoint interno, deshabilitado en producción
docker ps                                             # STATUS: Up … (healthy)
docker logs -f shipnow-api                            # logs de la API
docker stop shipnow-api                               # cierre ordenado (SIGTERM)
```

### Puerto

La API escucha en **`8080`** (`PORT`), en local y dentro del contenedor (valor por defecto de la imagen). Desde la máquina se accede por el puerto que se mapee con `-p` (`8080` en los ejemplos). `EXPOSE` es declarativo y queda fijado al construir la imagen: si se pasa otro `PORT` al ejecutar el contenedor, la API y el `HEALTHCHECK` lo usan, y hay que mapear ese mismo puerto (`-e PORT=9000 -p 8080:9000`).

### Qué no se sube al repositorio (ni entra en la imagen)

| Archivo o carpeta | `.gitignore` | `.dockerignore` | Por qué |
| ----------------- | :----------: | :-------------: | ------- |
| `.env`, `.env.test`, `.env.production` | ✔ | ✔ | Tienen la URI real de la base, con credenciales. Solo se versionan los `.example` |
| `node_modules/` | ✔ | ✔ | Se instala con `npm install` / `npm ci` (en la imagen, sin devDependencies) |
| `logs/` (salvo `logs/.gitkeep`), `*.log` | ✔ | ✔ | Los genera la app en tiempo de ejecución |
| `uploads/` | ✔ | ✔ | Archivos de los usuarios (documentos de identidad): datos personales |
| `coverage/`, `.nyc_output/`, `tmp/`, `*.tmp` | ✔ | ✔ | Reportes y archivos temporales |
| `.git/`, `tests/`, `.mocharc.json`, `_base/`, `README.md`, archivos de Docker | — | ✔ | No los necesita la app para ejecutarse: la imagen solo lleva `package.json`, las dependencias de producción y `src/` |

### Logs en el contenedor

- La consola es la salida principal: **`docker logs shipnow-api`** (o `docker compose logs api`) muestra todo lo que registra la app desde el nivel `info`, sin colores.
- Los archivos (`error.log` y `app-AAAA-MM-DD.log`, con la misma rotación que en local) se escriben en `/app/logs`. Se pierden al borrar el contenedor salvo que se monte un volumen (`-v shipnow-logs:/app/logs`, como en los ejemplos).
- Para ver una línea por request en producción sin cambiar el código: `LOG_LEVEL=http`.

### Uploads en el contenedor

- Los archivos se guardan en `/app/uploads/users` y `/app/uploads/deliveries`, **fuera del repositorio** (`.gitignore`) y fuera de la imagen (`.dockerignore`).
- El sistema de archivos de un contenedor es **efímero**: sin el volumen `-v shipnow-uploads:/app/uploads`, los documentos se pierden al recrear el contenedor mientras sus metadatos siguen en MongoDB (la descarga respondería `404 DOCUMENT_NOT_FOUND`).
- Criterio de almacenamiento: el disco del servidor sirve para este alcance (un solo contenedor, con volumen), con límites de tamaño, tipo y cantidad por entidad, y los archivos se borran junto con su usuario o con los datos de prueba. Para escalar a varias instancias o a un hosting sin disco persistente, el paso siguiente es un almacenamiento de objetos (S3, Cloudinary): solo cambiaría `diskStorage` en `src/config/multer.config.js` y la descarga.

## Estructura del proyecto

```
src/
├── config/
│   ├── env.config.js      # carga dotenv, valida y exporta la config congelada
│   ├── multer.config.js   # carga de archivos: carpetas, nombres, tipos, tamaño y errores
│   └── index.js           # re-export de la config
├── constants/
│   └── index.js           # roles, estados, prioridades, HTTP_STATUS, MOCKS (Object.freeze)
├── controllers/           # req/res: leen parámetros, llaman al Service y eligen el status de éxito
├── services/              # lógica y reglas de negocio (incluye mock.service.js y document.service.js)
├── repositories/          # único lugar que usa Mongoose (consultas, filtros, proyecciones)
├── models/                # solo esquemas de Mongoose (user, product, order, delivery y los metadatos de archivos)
├── mocks/                 # generadores de datos simulados (funciones puras con Faker)
├── routes/                # path → método del Controller; index.js monta las rutas internas solo fuera de producción
├── errors/                # diccionario de errores, AppError y errores personalizados del dominio
├── middlewares/           # errorHandler (único lugar que arma respuestas de error) y requestLogger
├── logger/                # configuración única de Winston (niveles, formato, transports, rotación)
├── docs/                  # documentación OpenAPI: configuración de Swagger, paths y components en YAML
├── db/                    # conexión a MongoDB
├── utils/                 # paginación, rutas de archivos, helpers
├── app.js                 # createApp(): arma Express (monta /api/docs y /api); no abre ningún puerto
└── server.js              # punto de entrada: conecta la DB, levanta el servidor y lo cierra ordenado (SIGTERM/SIGINT)
tests/                     # tests funcionales (ver Testing)
logs/                      # archivos de log generados (ignorados por Git, salvo .gitkeep)
uploads/                   # archivos subidos (ignorada por Git, ver Carga de archivos)
.env.example               # plantillas de variables: desarrollo, testing (.env.test.example) y producción (.env.production.example)
Dockerfile                 # imagen de la API (ver Producción y Docker)
.dockerignore              # lo que no entra en la imagen
docker-compose.yml         # API + MongoDB con un solo comando
```

### Flujo de una request

```
HTTP → Router → Controller → Service → Repository → Model (Mongoose) → MongoDB
                    │            │
                    │            └─ throw new UserNotFoundError(id)
                    └─ no lo atrapa: Express lo deriva → errorHandler → respuesta JSON
```

- Los **Controllers** nunca importan Mongoose: solo conocen al Service.
- Los **Services** detectan los casos inválidos y lanzan un error personalizado del dominio; el middleware `errorHandler` es el único que lo convierte en respuesta (ver [Manejo de errores](#manejo-de-errores)).
- Los Services rechazan con `400` los campos obligatorios vacíos o con solo espacios, tanto al crear como al actualizar (PUT).
- Los campos de texto tienen que llegar como string: un array u objeto (`{"email": ["ana@mail.com"]}`, `{"code": {"$ne": null}}`) responde `400 INVALID_FIELD_TYPE` antes de validar el formato o de consultar MongoDB.
- `process.env` solo se lee en `src/config/env.config.js`.

## Documentación de la API (Swagger)

La API se documenta con **OpenAPI 3** y se puede consultar y probar desde el navegador con Swagger UI.

| Ruta                                   | Qué devuelve |
| -------------------------------------- | ------------ |
| **`GET /api/docs`**                    | Swagger UI: documentación interactiva, con "Try it out" para ejecutar cada endpoint |
| `GET /api/docs.json`                   | La especificación OpenAPI en JSON (para importarla en Postman, Insomnia, etc.) |

Con el servidor levantado (`npm run dev`, ver [Cómo correrlo localmente](#cómo-correrlo-localmente)), abrir **[http://localhost:8080/api/docs](http://localhost:8080/api/docs)**. Si en `.env` se usa otro `PORT`, la ruta es la misma con ese puerto: el servidor que figura en la documentación es `PUBLIC_URL` o, si no está definida, `http://localhost:<PORT>`. En producción la documentación no incluye los endpoints internos (Mocks y Logger), y se puede apagar con `SWAGGER_ENABLED=false` (ver [Endpoints internos en producción](#endpoints-internos-en-producción)).

### Qué está documentado

La información general (nombre, versión tomada del `package.json`, descripción, propósito y servidor local) está al principio de la página. Los endpoints están agrupados por **tags**:

| Tag          | Endpoints | Notas |
| ------------ | --------- | ----- |
| `Users`      | `GET/POST /api/users`, `GET/PUT/DELETE /api/users/{uid}`, `PATCH /api/users/{uid}/role` | Alta, edición, cambio de rol y baja |
| `Orders`     | `GET/POST /api/orders`, `GET /api/orders/{oid}`, `PATCH /api/orders/{oid}/status` | Alta, consulta con filtros por estado y prioridad, y cambio de estado |
| `Deliveries` | `GET /api/deliveries`, `GET /api/deliveries/{did}` | Solo lectura, filtro por estado |
| `Uploads`    | `POST/GET /api/users/{uid}/documents`, `GET /api/users/{uid}/documents/{docId}/file`, `POST/GET /api/deliveries/{did}/proofs`, `GET /api/deliveries/{did}/proofs/{proofId}/file` | Cargas como `multipart/form-data`: campo del archivo, `documentType` con sus valores, tipos y tamaño aceptados, respuesta y errores |
| `Mocks`      | `GET /api/mocks/{users,couriers,orders,deliveries}`, `POST /api/mocks/seed`, `POST /api/mocks/seed/{users,couriers,orders}`, `DELETE /api/mocks/seed` | Separa lo que solo genera datos (GET) de lo que escribe en MongoDB (POST/DELETE). No figura en producción |
| `Logger`     | `GET /api/loggerTest` | Aclarado como herramienta de validación, no funcionalidad de negocio. No figura en producción |
| `Products`   | `GET/POST /api/products`, `GET/PUT/DELETE /api/products/{pid}` | Catálogo |
| `Health`     | `GET /api/health` | Estado de la API (health check): `200` o `503` sin conexión a MongoDB |

Cada endpoint indica método, ruta, descripción, parámetros de ruta y de query, body esperado (si lleva), la respuesta exitosa con su schema y **todas las respuestas de error que puede devolver**, con un ejemplo por cada `code` posible (por ejemplo, el `400` de `POST /api/users` muestra `MISSING_REQUIRED_FIELDS`, `INVALID_FIELD_TYPE`, los tres `VALIDATION_ERROR` e `INVALID_JSON`).

**Schemas reutilizables** (`components/schemas`): `User`, `Order`, `OrderItem`, `Delivery`, `Product`, `SuccessResponse`, `ErrorResponse` (con el enum `ErrorCode` del diccionario), `PaginatedResult`, los bodies de entrada (`UserCreate`, `UserUpdate`, `UserRoleChange`, `ProductCreate`, `ProductUpdate`), los datos simulados (`MockUser`, `MockOrder`, `MockDelivery`…), los resultados de la carga de mocks y del logger, y los de archivos (`StoredFile`, `UserDocument`, `DeliveryProof` y los bodies multipart `UserDocumentUpload` y `DeliveryProofUpload`). Además hay **parámetros**, **respuestas de error** (`UserNotFound`, `MockSeedForbidden`, `InternalServerError`…) y **ejemplos de error** reutilizables.

Los errores documentados son los del [diccionario de errores](#diccionario-de-errores), con el mismo `code`, status, `message` y `details` que devuelve la API: datos inválidos (`400`), recurso no encontrado (`404`), conflictos (`409`), cantidad inválida en mocks (`MOCK_INVALID_QUANTITY`, `MOCK_NEGATIVE_QUANTITY`, `MOCK_QUANTITY_OUT_OF_RANGE`), estado inválido en pedidos y entregas (`INVALID_STATUS`), carga deshabilitada en producción (`403`) y error interno (`500`). La API **no tiene autenticación**, así que no hay respuestas `401`.

### Cómo está organizado

La configuración de Swagger está separada de las rutas: los routers no tienen comentarios ni código de Swagger.

```
src/docs/
├── swagger.js               # configuración: info general, servidor, tags y armado de la spec con swagger-jsdoc
├── components/
│   ├── schemas.yaml         # entidades, bodies de entrada, SuccessResponse, ErrorResponse, PaginatedResult
│   ├── parameters.yaml      # uid, oid, did, pid, page, limit, qty, role
│   ├── responses.yaml       # respuestas de error reutilizables (404, 403, 413, 500, cantidades inválidas…)
│   └── examples.yaml        # un ejemplo por cada error, con el mismo code, message y details de la API
└── paths/                   # un archivo por módulo
    ├── users.yaml   orders.yaml   deliveries.yaml   mocks.yaml
    └── uploads.yaml logger.yaml   products.yaml     health.yaml
```

`app.js` solo monta el resultado:

```js
app.get('/api/docs.json', (req, res) => res.json(spec)); // spec = createSwaggerSpec({ … })
app.use('/api/docs', swaggerUi.serveFiles(spec, swaggerUiOptions), swaggerUi.setup(spec, swaggerUiOptions));
```

`swagger.js` usa `failOnErrors: true`, así que un YAML mal escrito frena el arranque con un error que indica el archivo y la línea, en lugar de publicar una documentación incompleta.

### Aclaraciones para probar los endpoints desde Swagger

- **Orden sugerido**: primero `POST /api/mocks/seed` (tag `Mocks`) para tener datos; después `GET /api/orders` o `GET /api/deliveries` y copiar un `_id` para probar los endpoints `/{oid}` y `/{did}`. Al terminar, `DELETE /api/mocks/seed` borra solo los datos de prueba.
- Los endpoints de carga de mocks **no reciben body**: las cantidades van como parámetros de query (`qty`, o `users`, `couriers` y `orders` en `/seed`), cada una entre 1 y 100.
- Con `NODE_ENV=production` el módulo de mocks no existe (`404`) ni figura en la documentación. Para probarlo, levantar el servidor con `NODE_ENV=development`.
- Swagger UI valida en el navegador que los parámetros numéricos sean enteros, así que no deja enviar `qty=abc` o `qty=2.5`. Para ver `MOCK_INVALID_QUANTITY` se puede usar `curl` (ver [Cómo probar los casos inválidos](#cómo-probar-los-casos-inválidos)); los negativos (`-5`) y fuera de rango (`0`, `1000`) sí se pueden probar desde Swagger.
- Los filtros de estado, prioridad y rol son texto libre (aceptan minúsculas), así que también se pueden probar valores inválidos como `status=volando`.
- Un id con formato inválido (por ejemplo `123`) responde `404`, igual que uno inexistente.
- `DELETE /api/users/{uid}` y `DELETE /api/products/{pid}` responden `204` sin body.
- En los `POST` del tag `Uploads`, Swagger UI muestra un selector de archivo y un desplegable para `documentType` (ver [Cómo probar la carga](#cómo-probar-la-carga)).
- Fuera de producción, los errores con causa técnica (`500`, `INVALID_JSON`) agregan `details.cause`; en producción `details` no la incluye.

## Manejo de errores

Ninguna ruta ni controller arma respuestas de error: todo error termina en el middleware global `errorHandler`, que es el único punto de la API que responde ante una falla.

### Estructura de la respuesta de error

Todos los errores, de cualquier módulo, responden con la misma forma:

```json
{
  "status": "error",
  "code": "USER_NOT_FOUND",
  "message": "Usuario con id \"123\" no encontrado.",
  "details": { "id": "123" }
}
```

| Campo     | Descripción |
| --------- | ----------- |
| `status`  | Siempre `"error"` (las respuestas correctas usan `"success"` y `payload`). |
| `code`    | Identificador estable del error, tomado del diccionario. Es lo que debería leer el cliente para decidir qué hacer. |
| `message` | Explicación legible del problema. |
| `details` | Datos extra del caso (campos faltantes, valores permitidos, parámetro recibido, etc.) o `null`. Siempre está presente. |

El status HTTP de la respuesta también sale del diccionario.

### Las tres piezas

```
src/errors/
├── errorDictionary.js   # diccionario: code + status HTTP + mensaje por defecto de cada error
├── AppError.js          # clase base; se construye a partir de una entrada del diccionario
├── customErrors.js      # errores del dominio: UserNotFoundError, InvalidStatusError, NegativeMockQuantityError…
└── index.js
src/middlewares/errorHandler.js   # middleware global
```

Cómo se reparte el trabajo entre capas:

1. **Service**: detecta el caso inválido y lanza el error del dominio. No sabe nada de `res`.

   ```js
   if (!user) throw new UserNotFoundError(id);
   ```

2. **Controller**: no tiene `try/catch` ni respuestas de error. Los métodos son `async` y Express 5 deriva automáticamente cualquier promesa rechazada al middleware de errores (equivale a `next(error)`).
3. **`errorHandler`**: convierte el error en la respuesta final. Si el error no es propio, lo traduce a uno del diccionario:

   | Lo que llega                                   | Se responde como             |
   | ---------------------------------------------- | ---------------------------- |
   | Error personalizado (`AppError`)               | su propio `code` y status    |
   | `ValidationError` / `CastError` de Mongoose    | `VALIDATION_ERROR` (400)     |
   | Clave duplicada de MongoDB (`E11000`)          | `DUPLICATE_KEY` (409)        |
   | Body con JSON mal formado                      | `INVALID_JSON` (400)         |
   | Ruta inexistente (`notFoundHandler` la deriva) | `ROUTE_NOT_FOUND` (404)      |
   | Cualquier otra cosa                            | `INTERNAL_SERVER_ERROR` (500) |

Cada error que pasa por el middleware queda registrado con el logger: los `4xx` como `warning` y los `5xx` como `error`, con el stack de la causa original (ver [Logging](#logging)). La causa técnica (por ejemplo, el mensaje del driver de MongoDB) se agrega en `details.cause` solo fuera de producción; con `NODE_ENV=production` nunca se expone.

### Diccionario de errores

| `code`                           | HTTP | Cuándo ocurre |
| -------------------------------- | ---- | ------------- |
| `VALIDATION_ERROR`               | 400  | Un campo tiene formato o valor inválido (email, precio, stock, edad…) |
| `MISSING_REQUIRED_FIELDS`        | 400  | Faltan campos obligatorios al crear |
| `BLANK_REQUIRED_FIELDS`          | 400  | Se intenta dejar vacío un campo obligatorio al actualizar |
| `INVALID_FIELD_TYPE`             | 400  | Un campo de texto (`email`, `password`, `code`, `title`…) llega como array, objeto o número |
| `NO_FIELDS_TO_UPDATE`            | 400  | Un `PUT` sin ningún campo editable |
| `INVALID_ROLE`                   | 400  | Rol fuera de `USER_ROLES` |
| `INVALID_STATUS`                 | 400  | Estado inválido de producto, pedido o entrega (en filtros o al cambiar el estado de un pedido) |
| `INVALID_PRIORITY`               | 400  | Prioridad de pedido inválida |
| `USER_NOT_FOUND`                 | 404  | Usuario inexistente |
| `PRODUCT_NOT_FOUND`              | 404  | Producto inexistente |
| `ORDER_NOT_FOUND`                | 404  | Pedido inexistente |
| `ORDER_STATUS_TRANSITION_NOT_ALLOWED` | 409 | El pedido no puede pasar a ese estado (ej. `PENDING` → `DELIVERED`, o un pedido ya `CANCELLED`) |
| `ORDER_COURIER_REQUIRED`         | 409  | Se intenta pasar a `ASSIGNED`, `IN_TRANSIT` o `DELIVERED` un pedido sin repartidor |
| `DELIVERY_NOT_FOUND`             | 404  | Entrega inexistente |
| `FILE_REQUIRED`                  | 400  | No llegó ningún archivo en el campo esperado (o la request no es `multipart/form-data`) |
| `INVALID_FILE_TYPE`              | 400  | El archivo no es PDF, JPG o PNG, su extensión no coincide con el tipo declarado, o su contenido (primeros bytes) no es de ese tipo |
| `FILE_TOO_LARGE`                 | 413  | El archivo supera los 5 MB |
| `UNEXPECTED_FILE_FIELD`          | 400  | El archivo llegó en otro campo, o llegó más de uno |
| `INVALID_DOCUMENT_TYPE`          | 400  | `documentType` ausente (en documentos de usuario) o fuera de los tipos permitidos |
| `DOCUMENT_NOT_FOUND`             | 404  | La entidad no tiene ese documento, o su archivo ya no está en el servidor |
| `DOCUMENT_LIMIT_REACHED`         | 409  | El usuario o la entrega ya tiene el máximo de 10 archivos (`MAX_DOCUMENTS_PER_ENTITY`) |
| `FILE_UPLOAD_FAILED`             | 500  | Falla del disco o de MongoDB al guardar el archivo o sus metadatos |
| `USER_EMAIL_ALREADY_REGISTERED`  | 409  | Email ya registrado |
| `PRODUCT_CODE_ALREADY_EXISTS`    | 409  | Código de producto repetido |
| `LAST_ADMIN_REQUIRED`            | 409  | Se intenta degradar o eliminar al último `ADMIN` |
| `MOCK_INVALID_QUANTITY`          | 400  | La cantidad de mocks no es un entero (`abc`, `2.5`, parámetro repetido) |
| `MOCK_NEGATIVE_QUANTITY`         | 400  | La cantidad de mocks es negativa |
| `MOCK_QUANTITY_OUT_OF_RANGE`     | 400  | La cantidad de mocks es `0` o supera `MOCKS.MAX_QTY` (100) |
| `MOCK_SEED_FORBIDDEN`            | 403  | Se intenta cargar o limpiar datos de prueba en producción |
| `MOCK_SEED_REQUIREMENTS_NOT_MET` | 409  | Se piden pedidos sin clientes y repartidores de prueba cargados |
| `MOCK_GENERATION_FAILED`         | 500  | Falla al generar los datos simulados |
| `MOCK_SEED_FAILED`               | 500  | Falla de MongoDB durante la carga de datos de prueba |
| `MOCK_CLEAR_FAILED`              | 500  | Falla de MongoDB al limpiar los datos de prueba |
| `ROUTE_NOT_FOUND`                | 404  | Ruta inexistente |
| `INVALID_JSON`                   | 400  | El body no es un JSON válido |
| `PAYLOAD_TOO_LARGE`              | 413  | El body supera el tamaño permitido |
| `BAD_REQUEST`                    | 400  | Otra solicitud mal formada (ej. parámetro de URL mal codificado o body multipart cortado) |
| `DUPLICATE_KEY`                  | 409  | Clave única repetida detectada por MongoDB |
| `INTERNAL_SERVER_ERROR`          | 500  | Error no previsto |

### Cómo probar los casos inválidos

Con el servidor levantado (`npm run dev`), cada comando devuelve el `code` indicado:

```bash
# Recursos inexistentes y rutas
curl "http://localhost:8080/api/users/123"                          # 404 USER_NOT_FOUND
curl "http://localhost:8080/api/orders/64b7f0000000000000000000"    # 404 ORDER_NOT_FOUND
curl "http://localhost:8080/api/no-existe"                          # 404 ROUTE_NOT_FOUND

# Filtros inválidos
curl "http://localhost:8080/api/orders?status=volando"              # 400 INVALID_STATUS
curl "http://localhost:8080/api/orders?priority=ya"                 # 400 INVALID_PRIORITY
curl "http://localhost:8080/api/users?role=jefe"                    # 400 INVALID_ROLE

# Datos inválidos en el body
curl -X POST http://localhost:8080/api/users -H "Content-Type: application/json" \
  -d '{"first_name":"Ana"}'                                         # 400 MISSING_REQUIRED_FIELDS
curl -X POST http://localhost:8080/api/users -H "Content-Type: application/json" \
  -d '{"first_name":"Ana","last_name":"Paz","email":"mal","password":"123456"}'   # 400 VALIDATION_ERROR
curl -X POST http://localhost:8080/api/users -H "Content-Type: application/json" \
  -d '{"first_name":'                                               # 400 INVALID_JSON
curl -X POST http://localhost:8080/api/users -H "Content-Type: application/json"   -d '{"first_name":"Ana","last_name":"Paz","email":["ana@mail.com"],"password":"123456"}'   # 400 INVALID_FIELD_TYPE
curl -X POST http://localhost:8080/api/products -H "Content-Type: application/json"   -d '{"title":"Caja","code":{"$ne":null},"price":10,"category":"embalaje"}'      # 400 INVALID_FIELD_TYPE
curl -X POST http://localhost:8080/api/products -H "Content-Type: application/json" \
  -d '{"title":"Caja","code":"BOX","price":-1,"category":"embalaje"}'             # 400 VALIDATION_ERROR
curl -X POST http://localhost:8080/api/orders -H "Content-Type: application/json" -d '{}'   # 400 MISSING_REQUIRED_FIELDS
curl -X PATCH http://localhost:8080/api/orders/<oid>/status -H "Content-Type: application/json"   -d '{"status":"volando"}'                                         # 400 INVALID_STATUS
curl -X PATCH http://localhost:8080/api/orders/<oid-pending>/status -H "Content-Type: application/json"   -d '{"status":"DELIVERED"}'                                       # 409 ORDER_STATUS_TRANSITION_NOT_ALLOWED
```

Para `409 USER_EMAIL_ALREADY_REGISTERED`, registrar dos veces el mismo usuario.

**Módulo de mocks** (cantidad inválida, valores negativos y límites):

```bash
curl "http://localhost:8080/api/mocks/users?qty=abc"                # 400 MOCK_INVALID_QUANTITY
curl "http://localhost:8080/api/mocks/users?qty=2.5"                # 400 MOCK_INVALID_QUANTITY
curl "http://localhost:8080/api/mocks/users?qty=-5"                 # 400 MOCK_NEGATIVE_QUANTITY
curl "http://localhost:8080/api/mocks/orders?qty=0"                 # 400 MOCK_QUANTITY_OUT_OF_RANGE
curl "http://localhost:8080/api/mocks/deliveries?qty=1000"          # 400 MOCK_QUANTITY_OUT_OF_RANGE
curl "http://localhost:8080/api/mocks/users?qty=2&role=jefe"        # 400 INVALID_ROLE
curl -X POST "http://localhost:8080/api/mocks/seed?users=-1"        # 400 MOCK_NEGATIVE_QUANTITY
curl -X POST "http://localhost:8080/api/mocks/seed?orders=999"      # 400 MOCK_QUANTITY_OUT_OF_RANGE
curl -X POST "http://localhost:8080/api/mocks/seed/orders?qty=5"    # 409 MOCK_SEED_REQUIREMENTS_NOT_MET (sin usuarios de prueba cargados)
```

Ejemplo de respuesta:

```json
{
  "status": "error",
  "code": "MOCK_NEGATIVE_QUANTITY",
  "message": "\"qty\" no puede ser negativo. Debe ser un entero entre 1 y 100.",
  "details": { "param": "qty", "received": "-5", "min": 1, "max": 100 }
}
```

**Falla durante la carga en MongoDB.** Con el servidor ya levantado, detener MongoDB y pedir una carga:

```bash
curl -X POST "http://localhost:8080/api/mocks/seed"                 # 500 MOCK_SEED_FAILED (tarda unos segundos)
```

```json
{
  "status": "error",
  "code": "MOCK_SEED_FAILED",
  "message": "No se pudieron cargar los datos de prueba en la colección \"users\".",
  "details": { "collection": "users", "rolledBack": false, "cause": "connect ECONNREFUSED 127.0.0.1:27017" }
}
```

El service envuelve cada paso de la carga: si MongoDB falla, no deja pasar el error crudo de Mongoose sino que responde `MOCK_SEED_FAILED` indicando la colección. Además, si la carga falla a mitad de camino (por ejemplo, se insertaron usuarios y pedidos pero fallan las entregas), borra por id lo que esa misma carga había insertado para no dejar datos a medias; `details.rolledBack` indica si pudo hacerlo (es `false` cuando la base está caída). Para que la respuesta no demore, la conexión usa `serverSelectionTimeoutMS` de 5 s.

Con `NODE_ENV=production`, cualquier `POST`/`DELETE` de `/api/mocks/seed` responde `403 MOCK_SEED_FORBIDDEN`.

## Logging

ShipNow usa **[Winston](https://github.com/winstonjs/winston)** como logger centralizado, con **winston-daily-rotate-file** para la rotación. No quedan `console.log` en el código: todo pasa por el logger.

### Configuración centralizada

La configuración vive en un solo módulo, `src/logger/logger.js` (niveles, colores, formato, transports y rotación). El resto del proyecto solo lo importa:

```js
import logger from '../logger/index.js';

logger.info(`Producto creado: ${product._id}`);
logger.warning('Se perdió la conexión con MongoDB');
```

Formato de cada línea (igual en consola y en archivos; en desarrollo la consola va con colores):

```
2026-10-14 18:25:10 [info]    Conexión a MongoDB establecida (localhost:27017/shipnow)
2026-10-14 18:25:10 [info]    Servidor ShipNow escuchando en el puerto 8080 (development)
2026-10-14 18:25:11 [warning] GET /api/orders/64b7f0000000000000000000 → 404 ORDER_NOT_FOUND: Pedido con id "64b7f0000000000000000000" no encontrado. {"details":{"id":"64b7f0000000000000000000"}}
2026-10-14 18:25:59 [error]   GET /api/orders → 500 INTERNAL_SERVER_ERROR: Error interno del servidor.
TypeError: Cannot read properties of undefined (reading "x")
    at ...
```

Los datos extra del log (por ejemplo, los `details` del error) se agregan en JSON al final de la línea, y en los errores `5xx` el stack va en las líneas siguientes.

### Niveles

| Nivel     | Prioridad | Para qué se usa en ShipNow |
| --------- | --------- | -------------------------- |
| `fatal`   | 0         | La app no puede arrancar: configuración inválida o falla en la conexión inicial a MongoDB |
| `error`   | 1         | Errores inesperados del servidor (`5xx`, incluido `FILE_UPLOAD_FAILED`), falla al deshacer una carga de mocks, errores de la conexión a MongoDB, documento registrado sin su archivo en disco |
| `warning` | 2         | Errores esperados o de negocio (`4xx`): datos inválidos, cantidad inválida en mocks, pedido no encontrado, ruta inexistente, intento de subir un tipo de archivo no permitido o con un contenido que no coincide con su tipo; MongoDB desconectado; carga de mocks deshecha |
| `info`    | 3         | Eventos normales importantes: servidor iniciado, conexión a MongoDB, usuario registrado o eliminado, cambio de rol, producto creado o dado de baja, carga y limpieza de datos de prueba (pedidos creados), documento o comprobante subido (ver [Logging de las cargas](#logging-de-las-cargas)) |
| `http`    | 4         | Una línea por request: método, ruta, status y duración (`requestLogger`) |
| `debug`   | 5         | Información de desarrollo: generación de datos simulados en `GET /api/mocks/*` |

Cada transport registra su nivel **y todos los más graves**. Por ejemplo, un transport en `info` registra `info`, `warning`, `error` y `fatal`.

### Comportamiento según el entorno

El nivel mínimo sale de `NODE_ENV` (la misma variable de entorno del Módulo 1):

| `NODE_ENV`    | Nivel mínimo | Qué se ve |
| ------------- | ------------ | --------- |
| `development` | `debug`      | Todo, con colores en consola |
| `production`  | `info`       | `info`, `warning`, `error` y `fatal`, sin colores |
| `test`        | `warning`    | Solo advertencias y errores, y únicamente en los archivos de `logs/test/`: la consola queda en silencio para no mezclar los logs con la salida de Mocha, y los errores que provocan los tests no se mezclan con los de desarrollo |

La variable opcional **`LOG_LEVEL`** pisa el nivel del entorno (por ejemplo, `LOG_LEVEL=http` en producción para ver una línea por request mientras se investiga un problema). Un valor inválido no deja arrancar la app.

Además, en producción la respuesta de error nunca incluye `details.cause`: el detalle técnico queda solo en los logs.

### Archivos y rotación

| Archivo                   | Qué guarda | Rotación |
| ------------------------- | ---------- | -------- |
| `logs/error.log`          | Solo `error` y `fatal` | Por tamaño: al llegar a 5 MB pasa a `error1.log`, `error2.log`… y se conservan 5 archivos (el más reciente siempre es `error.log`) |
| `logs/app-AAAA-MM-DD.log` | Todos los logs desde el nivel mínimo del entorno | Por fecha: un archivo por día (o cada 20 MB); los anteriores se comprimen (`.gz`) y se borran a los **14 días** |
| `logs/.app-audit.json`    | Registro interno de winston-daily-rotate-file para saber qué archivos borrar | — |

La carpeta `logs/` se resuelve desde la raíz del proyecto (no depende del directorio desde el que se ejecute `node`) y se crea sola si no existe. Con `NODE_ENV=test` los mismos archivos se escriben en **`logs/test/`**: cada `npm test` provoca errores a propósito (404, 400, el `fatal` de `/api/loggerTest`), y así no aparecen en el `error.log` de desarrollo.

### Qué se ignora en Git

```gitignore
*.log
logs/*
!logs/.gitkeep
uploads/
```

La carpeta `logs/` queda en el repositorio solo con un `.gitkeep` vacío. Los archivos que genera la app (`error.log`, `app-*.log`, los `.gz` rotados y el audit) no se suben.

### Endpoint de prueba — `GET /api/loggerTest`

Es una herramienta interna para validar la configuración, no una funcionalidad del negocio, y **no existe en producción** (responde `404`, ver [Endpoints internos en producción](#endpoints-internos-en-producción)). Genera un log de cada nivel (`debug`, `http`, `info`, `warning`, `error`, `fatal`) con el prefijo `[loggerTest]` y responde qué niveles se registraron según el entorno:

```bash
curl "http://localhost:8080/api/loggerTest"
```

```json
{
  "status": "success",
  "payload": {
    "nivelMinimo": "debug",
    "registrados": ["debug", "http", "info", "warning", "error", "fatal"],
    "omitidos": [],
    "enErrorLog": ["error", "fatal"]
  }
}
```

**Cómo validar que funciona:**

1. **Consola**: con `NODE_ENV=development` aparecen las 6 líneas, cada nivel con su color:

   ```
   2026-10-14 18:25:11 [debug]   [loggerTest] Detalle de depuración: filtro de pedidos { status: "PENDING", page: 1 }
   2026-10-14 18:25:11 [http]    [loggerTest] GET /api/orders/A-102 200 - 8.4 ms
   2026-10-14 18:25:11 [info]    [loggerTest] Pedido #A-102 creado correctamente
   2026-10-14 18:25:11 [warning] [loggerTest] Pedido #A-102 sin repartidor asignado
   2026-10-14 18:25:11 [error]   [loggerTest] Falló la creación del pedido: ValidationError (campo "destino" requerido)
   2026-10-14 18:25:11 [fatal]   [loggerTest] Se perdió la conexión con MongoDB y no se pudo restablecer
   2026-10-14 18:25:11 [http]    GET /api/loggerTest 200 - 8.2 ms
   ```

2. **`logs/error.log`**: solo tiene las líneas `[error]` y `[fatal]`, nunca `info` ni `debug`.
3. **`logs/app-AAAA-MM-DD.log`** (fecha del día): tiene todas las líneas que salieron por consola.
4. **Producción**: con `NODE_ENV=production` el endpoint no está montado. El nivel mínimo es `info`: `debug` y `http` no aparecen ni en consola ni en archivos (salvo que se cambie con `LOG_LEVEL`).

Otros eventos para ver en los logs:

```bash
curl "http://localhost:8080/api/mocks/users?qty=abc"           # warning: MOCK_INVALID_QUANTITY con el valor recibido
curl "http://localhost:8080/api/no-existe"                     # warning: ROUTE_NOT_FOUND
curl -X POST "http://localhost:8080/api/mocks/seed?orders=5"   # info: carga completa (pedidos creados)
```

Para ver un `fatal` real, arrancar con MongoDB apagado o con una variable de entorno inválida (ver [Si falta una variable](#si-falta-una-variable)). Igual que los errores `5xx` del `errorHandler`, el `fatal` del arranque lleva el stack en las líneas siguientes, para saber dónde falló:

```
2026-10-14 18:25:54 [fatal]   No se pudo iniciar la aplicación: Error al conectar con MongoDB: connect ECONNREFUSED 127.0.0.1:27017
Error: Error al conectar con MongoDB: connect ECONNREFUSED 127.0.0.1:27017
    at connectDB (file:///.../src/db/connection.js:...)
    ...
```

Si el arranque falla después de conectar a MongoDB (por ejemplo, con el puerto ocupado), `server.js` registra el `fatal`, cierra la conexión con `disconnectDB` y el proceso termina con código 1 en lugar de quedar colgado:

```
2026-10-23 15:49:33 [info]    Conexión a MongoDB establecida (localhost:27017/shipnow)
2026-10-23 15:49:33 [fatal]   No se pudo iniciar la aplicación: listen EADDRINUSE: address already in use :::8080
Error: listen EADDRINUSE: address already in use :::8080
    at Server.setupListenHandle [as _listen2] (node:net:...)
    ...
2026-10-23 15:49:33 [info]    Conexión a MongoDB cerrada
```

### Cómo se reparte por capas

```
logger/logger.js                 → configuración única (niveles, formato, transports, rotación)
middlewares/requestLogger.js     → nivel http: una línea por request
middlewares/errorHandler.js      → warning para 4xx, error (con stack) para 5xx; la respuesta al cliente no cambia
server.js / db/connection.js     → arranque, conexión a MongoDB y sus cambios de estado; fatal si no puede iniciar
services/*.service.js            → eventos del negocio (info) y de los mocks (debug / info)
controllers/logger.controller.js → endpoint de prueba
```

El logger complementa al manejo de errores, no lo reemplaza: el `errorHandler` sigue siendo el único que arma la respuesta, y además deja registro de cada error.

## Módulo de mocking — `/api/mocks`

Genera **usuarios (clientes), repartidores, pedidos y entregas** con [Faker](https://fakerjs.dev/) respetando los modelos reales y las constantes del dominio. Hay dos tipos de endpoints:

- **`GET`** → solo **devuelven** datos simulados. No escriben nada en la base.
- **`POST` / `DELETE`** → **insertan** (o limpian) datos de prueba en MongoDB.

Es una herramienta de desarrollo y testing: **con `NODE_ENV=production` no se monta** y todas sus rutas responden `404` (ver [Endpoints internos en producción](#endpoints-internos-en-producción)).

### Endpoints que solo devuelven datos (no guardan)

| Método | Ruta                    | Query                                  | Devuelve |
| ------ | ----------------------- | -------------------------------------- | -------- |
| GET    | `/api/mocks/users`      | `qty` (1–100, def. 10), `role` opcional | Array de usuarios. Sin `role`, el rol sale al azar entre `USER` y `COURIER` |
| GET    | `/api/mocks/couriers`   | `qty`                                  | Array de usuarios con rol `COURIER` |
| GET    | `/api/mocks/orders`     | `qty`                                  | `{ customers, orders }`: los pedidos referencian a esos clientes |
| GET    | `/api/mocks/deliveries` | `qty`                                  | `{ customers, couriers, orders, deliveries }`: set completo y relacionado |

Ejemplo:

```bash
curl "http://localhost:8080/api/mocks/users?qty=2"
```

```json
{
  "status": "success",
  "payload": [
    {
      "_id": "3d205b75baae97da7cd9fa18",
      "first_name": "Mario",
      "last_name": "Miramontes Jaimes",
      "email": "mario.miramontesjaimes.9ab0a@shipnow.test",
      "age": 53,
      "role": "USER"
    },
    {
      "_id": "c08d33103c1fc58a2f7950fe",
      "first_name": "Alejandra",
      "last_name": "Galarza Báez",
      "email": "alejandra.galarzabaez.4hi9o@shipnow.test",
      "age": 27,
      "role": "COURIER"
    }
  ]
}
```

### Endpoints que insertan en MongoDB

| Método | Ruta                       | Query                                                      | Respuesta (`payload`) |
| ------ | -------------------------- | ---------------------------------------------------------- | --------------------- |
| POST   | `/api/mocks/seed`          | `users` (def. 10), `couriers` (def. 3), `orders` (def. 20) | `{ insertados: { users, couriers, orders, deliveries } }` |
| POST   | `/api/mocks/seed/users`    | `qty`, `role` opcional                                     | `{ insertados: 10, coleccion: "users" }` |
| POST   | `/api/mocks/seed/couriers` | `qty`                                                      | `{ insertados: 3, coleccion: "users", rol: "COURIER" }` |
| POST   | `/api/mocks/seed/orders`   | `qty`                                                      | `{ insertados: 5, coleccion: "orders", entregas: 5 }` |
| DELETE | `/api/mocks/seed`          | —                                                          | `{ eliminados: { users, orders, deliveries } }` |

### Cómo usar la carga de datos de prueba

**Opción 1: todo de una vez** (recomendada). Crea clientes, repartidores, pedidos de esos clientes y una entrega por pedido:

```bash
curl -X POST "http://localhost:8080/api/mocks/seed?users=10&couriers=3&orders=20"
# { "status": "success", "payload": { "insertados": { "users": 10, "couriers": 3, "orders": 20, "deliveries": 20 } } }
```

**Opción 2: paso a paso.** Los pedidos se generan para los clientes y repartidores de prueba que ya estén en la base, así que hay que cargarlos primero:

```bash
curl -X POST "http://localhost:8080/api/mocks/seed/users?qty=10"
curl -X POST "http://localhost:8080/api/mocks/seed/couriers?qty=3"
curl -X POST "http://localhost:8080/api/mocks/seed/orders?qty=5"
```

Si se piden pedidos sin haber cargado usuarios de prueba, responde `409 MOCK_SEED_REQUIREMENTS_NOT_MET` con un mensaje que indica qué cargar.

**Verificar lo insertado** con los endpoints normales de la API:

```bash
curl "http://localhost:8080/api/users?role=COURIER"
curl "http://localhost:8080/api/orders?status=DELIVERED"      # trae el cliente populado
curl "http://localhost:8080/api/deliveries?status=IN_TRANSIT" # trae pedido y repartidor populados
```

**Limpiar** los datos de prueba (no toca datos reales):

```bash
curl -X DELETE "http://localhost:8080/api/mocks/seed"
```

Los usuarios que se cargan en la base tienen la contraseña `coder123`, guardada hasheada con bcrypt. El hash se genera solo en la carga (`POST /api/mocks/seed…`): los `GET` de mocks devuelven los usuarios sin contraseña.

### Carga controlada

- `qty` (y `users`, `couriers`, `orders`) debe ser un entero entre 1 y `MOCKS.MAX_QTY` (100); si no, responde `400` con un código distinto según el motivo: `MOCK_INVALID_QUANTITY` (no es un entero), `MOCK_NEGATIVE_QUANTITY` (negativo) o `MOCK_QUANTITY_OUT_OF_RANGE` (0 o más del máximo). `role` se valida contra `USER_ROLES` (`INVALID_ROLE`).
- Los endpoints de escritura responden **`403 MOCK_SEED_FORBIDDEN` si `NODE_ENV=production`**: es una segunda barrera, porque en producción el módulo ni siquiera se monta.
- Si MongoDB falla durante la carga, responde `500 MOCK_SEED_FAILED` y deshace lo que esa carga haya llegado a insertar. Ver [cómo probar los casos inválidos](#cómo-probar-los-casos-inválidos).
- Todos los usuarios de prueba usan el dominio `@shipnow.test` (`MOCKS.EMAIL_DOMAIN`). `POST /seed/orders` solo usa usuarios de prueba, y `DELETE /seed` borra solo esos usuarios, sus pedidos y sus entregas.
- Los emails llevan un sufijo aleatorio para no chocar con el índice único.
- La inserción usa `insertMany`, que corre las validaciones de los esquemas de Mongoose (enums, `required`, etc.).

### Reglas de consistencia de los datos generados

| Entidad    | Reglas |
| ---------- | ------ |
| Usuario    | Misma forma que `UserModel` (`first_name`, `last_name`, `email`, `age`, `role`). El `password` (hash de `coder123`) se agrega solo al insertarlos con los seed. El rol siempre sale de `USER_ROLES`. |
| Repartidor | Es un usuario con rol `USER_ROLES.COURIER`. |
| Pedido     | `customer` referencia a un usuario `USER`. `status` sale de `ORDER_STATUS` y `priority` de `ORDER_PRIORITY`. El `total` se calcula a partir de los ítems. `createdAt` cae en los últimos 30 días. |
| Entrega    | Una por pedido (`order` es único). El `status` **no es aleatorio**: se deriva del estado del pedido con `DELIVERY_STATUS_BY_ORDER_STATUS`. Lleva `courier` solo si el estado está en `DELIVERY_STATUSES_WITH_COURIER` (el esquema también lo exige). Las fechas nunca son anteriores a la creación del pedido: la entrega se crea junto con él (`createdAt` igual), `estimatedAt` se calcula desde esa fecha según la prioridad y `deliveredAt` (solo si fue entregada) cae entre la creación del pedido y hoy. |

| Estado del pedido | Estado de la entrega | Repartidor |
| ----------------- | -------------------- | ---------- |
| `PENDING`         | `WAITING_COURIER`    | no         |
| `ASSIGNED`        | `ASSIGNED`           | sí         |
| `IN_TRANSIT`      | `IN_TRANSIT`         | sí         |
| `DELIVERED`       | `DELIVERED`          | sí         |
| `CANCELLED`       | `CANCELLED`          | no         |

### Cómo se reparte por capas

```
mocks.router.js     → solo path → método del controller
mock.controller.js  → lee query params, llama al service, elige 200/201
mock.service.js     → valida qty/rol, bloquea producción, arma las relaciones, decide qué insertar
                      y lanza los errores del dominio (cantidad inválida, falla de generación o de carga)
mocks/*.mock.js     → generadores puros con Faker (no conocen Express ni Mongoose)
*.repository.js     → insertMany / deleteMany / búsqueda de ids
*.model.js          → esquemas que validan lo que se inserta
```

## Carga de archivos

La API recibe **documentos de usuario** y **comprobantes de entrega** como `multipart/form-data` con **[Multer](https://github.com/expressjs/multer)**. Cada archivo se guarda en una carpeta del servidor y queda asociado a su entidad: en MongoDB se registran solo sus **metadatos**, nunca el archivo.

### Endpoints de carga

| Método | Ruta | Campos del form | Respuesta |
| ------ | ---- | --------------- | --------- |
| POST   | `/api/users/:uid/documents` | `document` (archivo) y `documentType`, los dos obligatorios | `201` con el usuario y todos sus `documents` |
| GET    | `/api/users/:uid/documents` | — | Metadatos de los documentos del usuario |
| GET    | `/api/users/:uid/documents/:docId/file` | — | El archivo, con su nombre original |
| POST   | `/api/deliveries/:did/proofs` | `proof` (archivo, obligatorio) y `documentType` (opcional) | `201` con la entrega y todos sus `proofs` |
| GET    | `/api/deliveries/:did/proofs` | — | Metadatos de los comprobantes de la entrega |
| GET    | `/api/deliveries/:did/proofs/:proofId/file` | — | El archivo, con su nombre original |

`GET /api/users/:uid` y `GET /api/deliveries/:did` también devuelven los `documents` y `proofs` de la entidad. Los listados (`GET /api/users`, `GET /api/deliveries`) no los incluyen, para que cada página pese poco.

### Qué tipos y tamaños aceptan

|                                  | Documentos de usuario | Comprobantes de entrega |
| -------------------------------- | --------------------- | ----------------------- |
| Campo del archivo                | `document`            | `proof`                 |
| Tipos de documento (`documentType`) | `ID_CARD` (DNI), `DRIVER_LICENSE` (licencia de conducir), `PROOF_OF_ADDRESS` (comprobante de domicilio). **Obligatorio** | `DELIVERY_PHOTO` (foto de la entrega) o `SIGNED_RECEIPT` (remito firmado). **Opcional**: `DELIVERY_PHOTO` por defecto |
| Tipos de archivo                 | PDF, JPG/JPEG o PNG   | PDF, JPG/JPEG o PNG     |
| Tamaño máximo                    | **5 MB**              | **5 MB**                |
| Archivos por carga               | 1                     | 1                       |
| Máximo por entidad               | **10** por usuario    | **10** por entrega      |
| Carpeta                          | `uploads/users/`      | `uploads/deliveries/`   |

`documentType` acepta minúsculas (`id_card` = `ID_CARD`). El tipo de archivo se valida en dos pasos:

1. **Mimetype y extensión juntos** (`application/pdf` → `.pdf`, `image/jpeg` → `.jpg`/`.jpeg`, `image/png` → `.png`): un `.exe` enviado como `application/pdf`, o un PDF renombrado a `.gif`, se rechaza antes de guardar nada.
2. **El contenido**: el mimetype y la extensión los declara el cliente, así que no alcanzan. Con el archivo ya guardado se leen sus primeros bytes (la firma o *magic number*) y tienen que ser los del tipo declarado: `%PDF-` para PDF, `FF D8 FF` para JPG y `89 50 4E 47 0D 0A 1A 0A` para PNG. Un texto llamado `dni.pdf` y enviado como `application/pdf`, un PNG renombrado a `.jpg` o un archivo vacío se rechazan, y el archivo se borra antes de responder.

### Configuración de Multer

Toda la configuración vive en **`src/config/multer.config.js`**, separada de los routers. Los routers solo agregan el middleware antes del controller:

```js
// src/routes/users.router.js
router.post('/:uid/documents', uploadUserDocument, userController.uploadDocument);
```

| Qué define | Cómo |
| ---------- | ---- |
| Dónde se guardan | `diskStorage` con una subcarpeta de `uploads/` por tipo de carga (`UPLOAD_TARGETS`). La carpeta se crea si no existe |
| Cómo se nombran | `<fecha en ms>-<UUID>.<extensión>`, por ejemplo `1794778518037-7e224bba-e20a-42c4-9710-e30f660800dd.pdf`. Nunca se usa el nombre que manda el cliente: no hay choques entre archivos ni rutas armadas con datos externos. El nombre original queda en los metadatos y es el que se usa al descargar |
| Tipos aceptados | `fileFilter` contra `ALLOWED_FILE_TYPES` (mimetype → extensiones), antes de escribir en disco. Después, `verifyFileContent` compara los primeros bytes del archivo guardado con `FILE_SIGNATURES` y, si no coinciden con el tipo declarado, lo borra |
| Tamaño máximo | `limits.fileSize` = 5 MB (`MAX_FILE_SIZE_BYTES`). Además `files: 1`, `fields: 5` y `fieldSize: 1 KB` |
| Errores de carga | `toUploadError` traduce los `MulterError` a errores del diccionario y, si no llegó ningún archivo, el middleware responde `FILE_REQUIRED`. Todos terminan en el `errorHandler`, con el formato de siempre |

**¿Por qué la carpeta depende del endpoint y no del tipo de documento?** Multer elige la carpeta cuando empieza a llegar el archivo, y en ese momento el campo `documentType` puede no haber llegado todavía (depende del orden en que el cliente arme el form). Por eso hay una carpeta por tipo de carga y el tipo de documento queda guardado en los metadatos.

### Estructura de carpetas

```
uploads/              # ignorada por Git: los archivos subidos nunca van al repositorio
├── users/            # documentos de usuario (DNI, licencias de conducir, comprobantes de domicilio)
├── deliveries/       # comprobantes de entrega (fotos, remitos firmados)
└── test/             # solo con NODE_ENV=test (users/ y deliveries/); npm test la vacía al empezar y al terminar
```

`uploads/` está en `.gitignore` y en `.dockerignore`, y se crea sola con la primera carga. En Docker conviene montarla como volumen (ver [Uploads en el contenedor](#uploads-en-el-contenedor)).

### Qué se guarda en MongoDB

Solo los metadatos, como subdocumento de la entidad a la que pertenece el archivo (`users.documents` o `deliveries.proofs`, con el esquema de `src/models/document.schema.js`):

```json
{
  "_id": "6afa25968292b0fba6cd7ac2",
  "documentType": "ID_CARD",
  "originalName": "dni.pdf",
  "fileName": "1794778518037-7e224bba-e20a-42c4-9710-e30f660800dd.pdf",
  "path": "uploads/users/1794778518037-7e224bba-e20a-42c4-9710-e30f660800dd.pdf",
  "mimeType": "application/pdf",
  "size": 184320,
  "uploadedAt": "2026-11-15T21:35:18.043Z"
}
```

`path` es relativa a la raíz del proyecto, así no depende de dónde esté instalado ni del sistema operativo. El `_id` es el que se usa para descargar el archivo.

### Ningún archivo queda suelto

- Si el tipo o el tamaño no son válidos, el archivo no se guarda (Multer borra lo que había empezado a escribir).
- Si el archivo se guardó pero después falla algo (tipo de documento inválido, la entidad no existe, MongoDB no responde), el service lo borra antes de responder el error.
- Al eliminar un usuario (`DELETE /api/users/:uid`) o los datos de prueba (`DELETE /api/mocks/seed`), también se borran sus archivos.

### Cómo se reparte por capas

```
users.router.js          → uploadUserDocument (Multer) → userController.uploadDocument
config/multer.config.js  → carpeta, nombre, tipos, tamaño, campo esperado y archivo requerido
user.controller.js       → pasa req.file y req.body.documentType al service; responde 201
user.service.js          → valida documentType y que el usuario exista; registra los metadatos;
                           si algo falla, borra el archivo
document.service.js      → lógica común a documentos y comprobantes (metadatos, descarte, descarga)
user.repository.js       → $push de los metadatos en users.documents
```

Los comprobantes siguen el mismo camino con `deliveries.router.js`, `uploadDeliveryProof`, `delivery.controller.js`, `delivery.service.js` y `delivery.repository.js`.

### Validaciones y errores

Se validan en este orden. Las tres primeras las hace Multer mientras llega el archivo, antes de guardarlo:

| Validación | Error |
| ---------- | ----- |
| El tipo de archivo está permitido (mimetype y extensión) | `400 INVALID_FILE_TYPE` |
| El archivo no supera los 5 MB | `413 FILE_TOO_LARGE` |
| El archivo llega en el campo esperado (`document` / `proof`) y es uno solo | `400 UNEXPECTED_FILE_FIELD` |
| Llegó un archivo (y la request es `multipart/form-data`) | `400 FILE_REQUIRED` |
| El contenido corresponde al tipo declarado (primeros bytes del archivo) | `400 INVALID_FILE_TYPE` (con `details.detected`) |
| `documentType` es válido (y, en usuarios, que se haya enviado) | `400 INVALID_DOCUMENT_TYPE` |
| La entidad existe | `404 USER_NOT_FOUND` / `404 DELIVERY_NOT_FOUND` |
| La entidad tiene menos de 10 archivos (`MAX_DOCUMENTS_PER_ENTITY`) | `409 DOCUMENT_LIMIT_REACHED` |
| Se pudo escribir el archivo y registrar los metadatos | `500 FILE_UPLOAD_FAILED` |
| Descarga: la entidad tiene ese documento y su archivo sigue en el servidor | `404 DOCUMENT_NOT_FOUND` |
| El body multipart llegó bien formado | `400 BAD_REQUEST` |

```json
{
  "status": "error",
  "code": "FILE_TOO_LARGE",
  "message": "El archivo supera el tamaño máximo de 5 MB.",
  "details": { "field": "document", "maxSizeBytes": 5242880 }
}
```

### Logging de las cargas

| Evento | Nivel | Ejemplo |
| ------ | ----- | ------- |
| Carga exitosa | `info` | `Documento ID_CARD cargado para el usuario 6afa…ac1: "dni.pdf" → uploads/users/1794…0dd.pdf (application/pdf, 180.0 KB)` |
| Comprobante asociado a una entrega | `info` | `Comprobante DELIVERY_PHOTO asociado a la entrega 6afa…596: "puerta.jpg" → uploads/deliveries/… (image/jpeg, 240.0 KB)` |
| Intento de subir un tipo no permitido | `warning` | `Intento de carga con un tipo no permitido en POST /api/users/6afa…ac1/documents: "animacion.gif" (image/gif)` |
| Contenido que no coincide con el tipo declarado | `warning` | `Intento de carga con un contenido que no coincide con el tipo declarado en POST /api/users/6afa…ac1/documents: "dni.pdf" (declarado application/pdf, detectado desconocido)` |
| Error al subir (`4xx`) | `warning` | `POST /api/users/6afa…ac1/documents → 413 FILE_TOO_LARGE: El archivo supera el tamaño máximo de 5 MB.` (lo registra el `errorHandler`) |
| Error al guardar (`5xx`) | `error` | `POST … → 500 FILE_UPLOAD_FAILED: No se pudo guardar el archivo.` con el stack de la causa |
| Documento registrado cuyo archivo ya no está en disco | `error` | `El documento 6afa…ac2 está en la base pero falta su archivo: uploads/users/…` |
| Archivos borrados junto con su entidad | `info` | `Archivos borrados junto con su entidad: 2` |

### Cómo probar la carga

**Desde Swagger** ([http://localhost:8080/api/docs](http://localhost:8080/api/docs), tag **`Uploads`**): con "Try it out", el campo `document` o `proof` muestra un selector de archivo y `documentType` un desplegable con los tipos permitidos. Las descargas muestran un link "Download file". Para tener ids, primero `POST /api/mocks/seed` y después copiar un `_id` de `GET /api/users` o `GET /api/deliveries`.

**Con curl** (curl arma el `multipart/form-data` con `-F` y toma el tipo del archivo por su extensión):

```bash
# Datos de prueba y los ids para usar
curl -X POST "http://localhost:8080/api/mocks/seed"
curl "http://localhost:8080/api/users?role=COURIER&limit=1"       # copiar el _id → <uid>
curl "http://localhost:8080/api/deliveries?limit=1"               # copiar el _id → <did>

# Cargas correctas
curl -X POST http://localhost:8080/api/users/<uid>/documents -F "document=@licencia.pdf" -F "documentType=DRIVER_LICENSE"   # 201
curl -X POST http://localhost:8080/api/deliveries/<did>/proofs -F "proof=@puerta.jpg"                                       # 201 (DELIVERY_PHOTO)
curl -X POST http://localhost:8080/api/deliveries/<did>/proofs -F "proof=@remito.pdf" -F "documentType=signed_receipt"      # 201

# Consultar y descargar
curl http://localhost:8080/api/users/<uid>/documents                          # copiar el _id del documento → <docId>
curl -OJ http://localhost:8080/api/users/<uid>/documents/<docId>/file         # lo guarda con su nombre original

# Errores
curl -X POST http://localhost:8080/api/users/<uid>/documents -F "documentType=ID_CARD"                                  # 400 FILE_REQUIRED
curl -X POST http://localhost:8080/api/users/<uid>/documents -F "document=@animacion.gif" -F "documentType=ID_CARD"     # 400 INVALID_FILE_TYPE
echo "no soy un PDF" > falso.pdf
curl -X POST http://localhost:8080/api/users/<uid>/documents -F "document=@falso.pdf" -F "documentType=ID_CARD"         # 400 INVALID_FILE_TYPE (contenido)
curl -X POST http://localhost:8080/api/users/<uid>/documents -F "document=@dni.pdf" -F "documentType=PASAPORTE"         # 400 INVALID_DOCUMENT_TYPE
curl -X POST http://localhost:8080/api/users/<uid>/documents -F "archivo=@dni.pdf" -F "documentType=ID_CARD"            # 400 UNEXPECTED_FILE_FIELD
curl -X POST http://localhost:8080/api/users/<uid>/documents -F "document=@grande.pdf" -F "documentType=ID_CARD"        # 413 FILE_TOO_LARGE
curl -X POST http://localhost:8080/api/users/64b7f0000000000000000000/documents -F "document=@dni.pdf" -F "documentType=ID_CARD"   # 404 USER_NOT_FOUND
curl -X POST http://localhost:8080/api/deliveries/64b7f0000000000000000000/proofs -F "proof=@puerta.jpg"                # 404 DELIVERY_NOT_FOUND
```

Para generar un PDF de más de 5 MB: `head -c 6000000 /dev/zero > grande.pdf`. Después de cada prueba se puede ver en `uploads/` que solo quedaron los archivos de las cargas exitosas.

## Endpoints

Todas las respuestas tienen la forma `{ status: 'success', payload }` o `{ status: 'error', code, message, details }` (ver [Manejo de errores](#manejo-de-errores)).

### Productos — `/api/products`

| Método | Ruta    | Descripción                                                                        |
| ------ | ------- | ---------------------------------------------------------------------------------- |
| GET    | `/`     | Lista productos. Query: `page`, `limit`, `category`, `status` (`AVAILABLE` por defecto u `OUT_OF_STOCK`) |
| GET    | `/:pid` | Obtiene un producto                                                                |
| POST   | `/`     | Crea un producto (`title`, `code`, `price`, `category` obligatorios; `description`, `stock` opcionales) |
| PUT    | `/:pid` | Actualiza campos de un producto                                                    |
| DELETE | `/:pid` | Baja lógica (pasa a `DISCONTINUED`)                                                |

### Usuarios — `/api/users`

| Método | Ruta         | Descripción                                                                   |
| ------ | ------------ | ----------------------------------------------------------------------------- |
| GET    | `/`          | Lista usuarios. Query: `page`, `limit`, `role`                                |
| GET    | `/:uid`      | Obtiene un usuario                                                            |
| POST   | `/`          | Registra un usuario (`first_name`, `last_name`, `email`, `password`; `age` opcional) |
| PUT    | `/:uid`      | Actualiza datos del usuario                                                   |
| PATCH  | `/:uid/role` | Cambia el rol (`{ "role": "ADMIN" }`, `"USER"` o `"COURIER"`)                 |
| DELETE | `/:uid`      | Elimina un usuario (y los archivos de sus documentos)                         |
| POST   | `/:uid/documents` | Sube un documento (`multipart/form-data`, ver [Carga de archivos](#carga-de-archivos)) |
| GET    | `/:uid/documents` | Lista los documentos del usuario                                         |
| GET    | `/:uid/documents/:docId/file` | Descarga un documento                                        |

Roles válidos: `ADMIN`, `USER` (cliente) y `COURIER` (repartidor).

### Pedidos — `/api/orders`

| Método | Ruta           | Descripción                                                                         |
| ------ | -------------- | ----------------------------------------------------------------------------------- |
| GET    | `/`            | Lista pedidos con el cliente populado. Query: `page`, `limit`, `status`, `priority` |
| GET    | `/:oid`        | Obtiene un pedido                                                                   |
| POST   | `/`            | Crea un pedido (`customer`, `items`, `shippingAddress` obligatorios; `priority` opcional) |
| PATCH  | `/:oid/status` | Cambia el estado (`{ "status": "CANCELLED" }`) respetando las transiciones permitidas |

- El pedido se crea en `PENDING` y sin entrega. El `code` (`ORD-XXXXXXXX`) y el `total` (suma de `quantity * unitPrice`) los calcula la API.
- El `customer` tiene que ser un usuario existente con rol `USER` (`404 USER_NOT_FOUND` si no existe, `400 VALIDATION_ERROR` si es repartidor o admin).
- Transiciones de estado: `PENDING` → `ASSIGNED` / `CANCELLED`; `ASSIGNED` → `IN_TRANSIT` / `CANCELLED`; `IN_TRANSIT` → `DELIVERED`. `DELIVERED` y `CANCELLED` son finales (`409 ORDER_STATUS_TRANSITION_NOT_ALLOWED`).
- `ASSIGNED`, `IN_TRANSIT` y `DELIVERED` exigen una entrega con repartidor (`409 ORDER_COURIER_REQUIRED`). Si el pedido tiene entrega, su estado se actualiza junto con el del pedido.

```bash
curl -X POST http://localhost:8080/api/orders   -H "Content-Type: application/json"   -d '{"customer":"<uid>","items":[{"title":"Silla","quantity":2,"unitPrice":45000}],"shippingAddress":{"street":"Av. Corrientes 1234","city":"Buenos Aires","zipCode":"C1043"}}'
```

### Entregas — `/api/deliveries`

| Método | Ruta    | Descripción                                                                        |
| ------ | ------- | ---------------------------------------------------------------------------------- |
| GET    | `/`     | Lista entregas con pedido y repartidor populados. Query: `page`, `limit`, `status` |
| GET    | `/:did` | Obtiene una entrega                                                                |
| POST   | `/:did/proofs` | Sube un comprobante (`multipart/form-data`, ver [Carga de archivos](#carga-de-archivos)) |
| GET    | `/:did/proofs` | Lista los comprobantes de la entrega                                        |
| GET    | `/:did/proofs/:proofId/file` | Descarga un comprobante                                       |

Las entregas no se crean ni se editan por la API (se generan con los mocks y cambian de estado junto con su pedido); solo se les cargan comprobantes.

### Herramientas internas

| Método | Ruta              | Descripción |
| ------ | ----------------- | ----------- |
| GET    | `/api/health`     | Estado de la API: entorno, uptime, hora y conexión a MongoDB (ver [Health check](#health-check--get-apihealth)) |
| GET    | `/api/loggerTest` | Genera un log de cada nivel (ver [Endpoint de prueba](#endpoint-de-prueba--get-apiloggertest)). No existe en producción |
| GET    | `/api/docs`       | Documentación interactiva con Swagger UI (ver [Documentación de la API](#documentación-de-la-api-swagger)) |
| GET    | `/api/docs.json`  | Especificación OpenAPI en JSON |

Ejemplo:

```bash
curl -X POST http://localhost:8080/api/products \
  -H "Content-Type: application/json" \
  -d '{"title":"Caja chica","code":"BOX-S","price":1500,"stock":10,"category":"embalaje"}'
```

## Testing

Suite de **tests funcionales** que prueba la API de punta a punta: cada test hace una request HTTP real a la app de Express y valida el status, la estructura del body y los datos importantes de la respuesta, tanto en los casos exitosos como en los errores esperados.

### Herramientas

| Herramienta | Para qué se usa |
| ----------- | --------------- |
| **[Mocha](https://mochajs.org/)** | Organiza y ejecuta los tests (`describe` / `it`) y los hooks de preparación y limpieza (`before`, `beforeEach`, `after`) |
| **[Chai](https://www.chaijs.com/)** | Validaciones con `expect` (status, claves del body, valores) |
| **[Supertest](https://github.com/ladjs/supertest)** | Hace las requests HTTP contra la app de Express sin levantar el servidor a mano |

Las tres están en `devDependencies`: no se instalan en producción.

### Cómo ejecutar los tests

1. Tener MongoDB corriendo (el mismo servidor local de desarrollo sirve: los tests usan **otra base**).
2. Crear el archivo de entorno de testing a partir del ejemplo:

   ```bash
   cp .env.test.example .env.test
   ```

3. Instalar las dependencias **incluidas las de desarrollo** (Mocha, Chai y Supertest están en `devDependencies`) y correr la suite:

   ```bash
   npm install --include=dev
   npm test
   ```

   `--include=dev` asegura que se instalen aunque la terminal tenga `NODE_ENV=production` o npm esté configurado con `omit=dev`: en esos casos un `npm install` solo omite las `devDependencies` y `npm test` falla con `mocha: not found`.

```
  Pedidos — /api/orders
    POST /api/orders
      ✔ crea el pedido en PENDING con código y total calculados por la API
      ✔ 400 MISSING_REQUIRED_FIELDS si faltan los datos obligatorios
      ✔ 404 USER_NOT_FOUND si el cliente no existe
    PATCH /api/orders/:oid/status
      ✔ 409 ORDER_STATUS_TRANSITION_NOT_ALLOWED si salta estados
  ...
  181 passing (5s)
```

Para correr una parte: `npm test -- --grep "POST /api/orders"` filtra por el nombre del `describe` o del `it`.

### Entorno de testing separado

|                      | Desarrollo (`npm run dev`) | Testing (`npm test`) |
| -------------------- | -------------------------- | -------------------- |
| Archivo de variables | `.env`                     | `.env.test` |
| `NODE_ENV`           | `development`              | `test` (lo fija `tests/setup.js`) |
| Base de datos        | `shipnow`                  | `shipnow_test` (**se vacía en cada test**) |
| Logs                 | consola + `logs/`          | solo `logs/test/` (la consola queda en silencio) |
| Archivos subidos     | `uploads/`                 | `uploads/test/` (**se vacía al empezar y al terminar**, y antes de cada test de carga) |

**Variables de entorno necesarias** (en `.env.test`, ver `.env.test.example`):

| Variable      | Valor de ejemplo                         | Notas |
| ------------- | ---------------------------------------- | ----- |
| `MONGODB_URI` | `mongodb://localhost:27017/shipnow_test` | **Base de testing obligatoria**: el nombre tiene que contener `test` |
| `NODE_ENV`    | `test`                                   | Igual se fuerza a `test` desde `tests/setup.js` |
| `PORT`        | `8081`                                   | Solo se usa para la URL que muestra Swagger: los tests no abren este puerto |

Cómo se separa:

- `src/config/env.config.js` lee `.env.test` cuando `NODE_ENV=test` y `.env` en cualquier otro caso: las variables de desarrollo nunca llegan a los tests.
- `tests/setup.js` se carga antes que cualquier test (`.mocharc.json`), fija `NODE_ENV=test`, conecta a MongoDB y **corta la ejecución si la base no es de testing** (si su nombre no contiene `test`), antes de borrar nada. Así un `.env.test` mal configurado nunca vacía la base de desarrollo.
- `.env.test` está en `.gitignore`; se versiona solo `.env.test.example`.

### La app separada del servidor

`src/app.js` crea y configura Express y lo exporta, sin llamar a `listen`. `src/server.js` es el único que conecta a MongoDB y abre el puerto. Los tests importan solo la app:

```js
// tests/helpers/api.js
import request from 'supertest';
import app from '../../src/app.js';

export const api = request(app); // Supertest la levanta en un puerto temporal para cada request
```

### Qué está cubierto

181 tests, con al menos un caso exitoso y uno de error por endpoint:

| Archivo | Endpoints | Casos exitosos | Errores validados |
| ------- | --------- | -------------- | ----------------- |
| `users.test.js` | `GET/POST /api/users`, `GET/PUT/DELETE /api/users/:uid`, `PATCH /api/users/:uid/role` | listado paginado sin contraseñas, filtro por rol, alta (rol `USER`, contraseña hasheada), edición, cambio de rol, baja | `INVALID_ROLE`, `USER_NOT_FOUND` (inexistente y formato inválido), `MISSING_REQUIRED_FIELDS`, `INVALID_FIELD_TYPE`, `VALIDATION_ERROR` (email, contraseña, edad), `USER_EMAIL_ALREADY_REGISTERED`, `PAYLOAD_TOO_LARGE`, `NO_FIELDS_TO_UPDATE`, `BLANK_REQUIRED_FIELDS`, `LAST_ADMIN_REQUIRED` |
| `orders.test.js` | `GET/POST /api/orders`, `GET /api/orders/:oid`, `PATCH /api/orders/:oid/status` | listado con cliente populado, filtros, paginación, alta con código y total calculados, consulta del pedido creado, cancelación, avance de estado que actualiza la entrega | `INVALID_STATUS`, `INVALID_PRIORITY`, `ORDER_NOT_FOUND`, `MISSING_REQUIRED_FIELDS` (body vacío y dirección incompleta), `VALIDATION_ERROR` (sin ítems, cantidad, precio, cliente que no es `USER`), `INVALID_FIELD_TYPE`, `USER_NOT_FOUND`, `INVALID_JSON`, `ORDER_STATUS_TRANSITION_NOT_ALLOWED`, `ORDER_COURIER_REQUIRED` |
| `deliveries.test.js` | `GET /api/deliveries`, `GET /api/deliveries/:did` | listado con pedido y repartidor populados, filtro por estado | `INVALID_STATUS`, `DELIVERY_NOT_FOUND` |
| `products.test.js` | `GET/POST /api/products`, `GET/PUT/DELETE /api/products/:pid` | catálogo, alta con estado derivado del stock, edición, baja lógica | `INVALID_STATUS`, `PRODUCT_NOT_FOUND`, `MISSING_REQUIRED_FIELDS`, `INVALID_FIELD_TYPE`, `VALIDATION_ERROR`, `PRODUCT_CODE_ALREADY_EXISTS`, `NO_FIELDS_TO_UPDATE` |
| `mocks.test.js` | `GET /api/mocks/{users,couriers,orders,deliveries}`, `POST /api/mocks/seed`, `POST /api/mocks/seed/{users,couriers,orders}`, `DELETE /api/mocks/seed` | generación con la cantidad y el rol pedidos (sin escribir en la base), relaciones entre pedidos, clientes, entregas y repartidores, carga en MongoDB, limpieza que conserva los datos reales | `MOCK_INVALID_QUANTITY` (texto, decimal, repetido), `MOCK_NEGATIVE_QUANTITY`, `MOCK_QUANTITY_OUT_OF_RANGE` (0 y 1000), `INVALID_ROLE`, `MOCK_SEED_REQUIREMENTS_NOT_MET` |
| `uploads.test.js` | `POST/GET /api/users/:uid/documents`, `GET /api/users/:uid/documents/:docId/file`, `POST/GET /api/deliveries/:did/proofs`, `GET /api/deliveries/:did/proofs/:proofId/file` | carga de PDF, JPG y PNG con los metadatos guardados y el archivo en disco con el mismo contenido, tipo de documento en minúsculas, tipo de comprobante por defecto, varios documentos por usuario, listado, **descarga con el nombre original y exactamente el contenido que se subió (byte a byte)**, borrado de los archivos al eliminar el usuario o los mocks | `FILE_REQUIRED` (sin archivo y con body JSON), `INVALID_FILE_TYPE` (GIF, extensión que no coincide, texto con nombre y tipo de PDF, PNG renombrado a `.jpg`, archivo vacío), `FILE_TOO_LARGE`, `UNEXPECTED_FILE_FIELD` (otro campo y dos archivos), `INVALID_DOCUMENT_TYPE` (inexistente y ausente), `USER_NOT_FOUND`, `DELIVERY_NOT_FOUND`, `DOCUMENT_NOT_FOUND` (id ajeno y archivo borrado del disco). En cada error se comprueba que **no quedó ningún archivo** en `uploads/test/` |
| `logger.test.js` | `GET /api/loggerTest` | niveles registrados y omitidos con `NODE_ENV=test` | `ROUTE_NOT_FOUND` (método inexistente) |
| `docs.test.js` | `GET /api/docs/`, `GET /api/docs.json` | Swagger UI responde HTML; la spec tiene versión, tags y los endpoints principales; las cargas están documentadas como `multipart/form-data` con el campo del archivo | `ROUTE_NOT_FOUND` (método inexistente) |
| `app.test.js` | `GET /api/health`, rutas inexistentes | health check con estado, entorno, uptime, hora y conexión a MongoDB, sin datos sensibles; sin header `X-Powered-By` | `ROUTE_NOT_FOUND` (dentro y fuera de `/api`), `BAD_REQUEST` (URL mal codificada) |

**Qué valida cada test.** No alcanza con que el endpoint responda:

- Éxito: status, `{ status: 'success', payload }` y las propiedades del payload (claves del recurso, valores calculados como el `total` o el `code`, que un usuario nunca traiga `password`, la estructura de la paginación…).
- Error: status, el formato del módulo de errores `{ status: 'error', code, message, details }`, el `code` interno y el contenido de `details` (campos faltantes, valor recibido, valores permitidos…). El helper `expectError` además comprueba que el status coincida con el que define el **diccionario de errores** para ese `code`.

**Coherencia con Swagger** (`docs.test.js`), comprobada automáticamente a partir de la spec:

- El enum `ErrorCode` documentado tiene exactamente los códigos del diccionario de errores.
- Cada ejemplo de error documentado usa el status HTTP que el diccionario le asigna a su `code` (por ejemplo, que `ORDER_NOT_FOUND` figure como `404`).
- **Cada endpoint documentado existe y responde uno de los status que figuran en su documentación** (por ejemplo, `GET /api/orders/{oid}` con un id inexistente responde `404`, como dice Swagger).

**Lo que no se cubre**, porque depende de condiciones que no se reproducen con la app en modo test: los `500` por caída de MongoDB o del disco (`INTERNAL_SERVER_ERROR`, `MOCK_SEED_FAILED`, `MOCK_CLEAR_FAILED`, `MOCK_GENERATION_FAILED`, `FILE_UPLOAD_FAILED`) y el `403 MOCK_SEED_FORBIDDEN`, que solo ocurre con `NODE_ENV=production`.

### Datos de prueba y limpieza

- **Datos controlados**: ningún test depende de datos cargados a mano. Cada test crea lo que necesita con los helpers de `tests/helpers/fixtures.js` (por ejemplo, un cliente válido antes de crear un pedido), que usan los generadores del módulo de mocks: todos los usuarios tienen email `@shipnow.test`.
- **Repetibles**: Faker usa una semilla fija (`tests/setup.js`), así que los datos generados son los mismos en cada corrida.
- **Limpieza**: cada grupo vacía la base de testing en un `beforeEach` (cada test arranca de cero) y de nuevo en el `after` del grupo; `tests/setup.js` también la vacía al empezar y al terminar la suite. Se usa `deleteMany` sobre cada colección para conservar los índices (como el de email único). Lo mismo con los archivos: `uploads/test/` se borra antes de cada test de carga y al terminar la suite, así **ningún archivo subido durante las pruebas queda en el proyecto**.
- **Archivos de prueba en memoria**: los PDF, JPG, PNG y GIF (con la firma real de su tipo), los archivos con contenido falso y el de más de 5 MB se arman con `Buffer` en `tests/helpers/uploads.js` y se envían con `.attach()` de Supertest. No hay archivos de prueba en el repositorio.
- **Independientes del orden**: como cada test prepara sus propios datos sobre una base vacía, la suite pasa igual corrida dos veces seguidas, en otro orden o archivo por archivo.

### Organización

```
.mocharc.json             # carga tests/setup.js, busca tests/**/*.test.js, timeout de 10 s
.env.test.example         # variables del entorno de testing
tests/
├── setup.js              # hooks globales: NODE_ENV=test, conexión, control de la base, limpieza
├── helpers/
│   ├── api.js            # Supertest sobre la app de Express
│   ├── assertions.js     # expectSuccess, expectError, expectPaginated, expectPublicUser
│   ├── db.js             # clearDatabase
│   ├── fixtures.js       # datos de prueba (clientes, repartidores, pedidos, entregas, productos)
│   └── uploads.js        # archivos de prueba en memoria, clearUploads, listUploads
├── users.test.js         # un archivo por recurso o módulo
├── orders.test.js
├── deliveries.test.js
├── products.test.js
├── mocks.test.js
├── uploads.test.js       # carga y descarga de documentos y comprobantes
├── logger.test.js
├── docs.test.js          # Swagger y coherencia con la API
├── production.test.js    # la app con las opciones de producción: sin endpoints internos, Swagger filtrado o apagado
├── config.test.js        # validación de las variables de entorno
└── app.test.js           # health y rutas inexistentes
```

## ¿Por qué separar así Service y Repository?

La regla que seguí: **el Repository sabe _cómo_ se guardan y buscan los datos; el Service decide _qué_ se hace con ellos.**

**Repository** (acceso a datos, sin decisiones de negocio):

- Es el único que importa Mongoose. Si mañana cambia la base, solo se tocan `repositories/` y `models/`.
- Encapsula detalles de persistencia que no deberían filtrarse hacia arriba, así que no es un simple "pasamanos" de `model.find()`:
  - **Filtro por defecto**: `ProductRepository` nunca devuelve productos `DISCONTINUED` (la baja lógica es un detalle de almacenamiento).
  - **Proyecciones**: `UserRepository` excluye siempre el hash de la contraseña, salvo que se pida explícitamente (`findByEmail(email, { includePassword: true })`, pensado para el futuro login).
  - **Paginación y conteo** en paralelo, `lean()` para devolver objetos planos.
  - Un id con formato inválido devuelve `null` en lugar de romper con un `CastError` de Mongoose.

**Service** (reglas del negocio, sin saber nada de MongoDB):

- **El estado del producto se deriva del stock**: con stock > 0 es `AVAILABLE`, si no, `OUT_OF_STOCK`. El cliente no puede forzar el estado.
- **El catálogo por defecto solo muestra productos con stock**; se puede pedir `OUT_OF_STOCK` explícitamente.
- **Unicidad** de `code` de producto y `email` de usuario (responde 409).
- **Los pedidos los calcula la API**: código, total y estado inicial `PENDING`; solo un `USER` puede hacer pedidos y los cambios de estado siguen `ORDER_STATUS_TRANSITIONS`.
- **Todo usuario nuevo es `USER`**: el rol solo se cambia por `PATCH /:uid/role`, validado contra `USER_ROLES`.
- **Nunca se puede quedar el sistema sin administradores**: no se puede degradar ni eliminar al último `ADMIN`.
- **Hash de contraseñas** con bcrypt antes de persistir.
- Validación de datos de entrada y *whitelist* de campos editables.

Con esta división, los Services reciben su Repository por constructor, así que se pueden testear con un repositorio falso sin levantar MongoDB.

## Constantes

`src/constants/index.js` concentra los valores del dominio en objetos congelados con `Object.freeze`, para no usar strings sueltos:

```js
USER_ROLES      = { ADMIN, USER, COURIER }
PRODUCT_STATUS  = { AVAILABLE, OUT_OF_STOCK, DISCONTINUED }
ORDER_STATUS    = { PENDING, ASSIGNED, IN_TRANSIT, DELIVERED, CANCELLED }
ORDER_STATUS_TRANSITIONS         // a qué estados puede pasar un pedido desde cada estado
ORDER_PRIORITY  = { LOW, NORMAL, HIGH, URGENT }
DELIVERY_STATUS = { WAITING_COURIER, ASSIGNED, IN_TRANSIT, DELIVERED, CANCELLED }
DELIVERY_STATUS_BY_ORDER_STATUS  // estado de la entrega según el del pedido
DELIVERY_STATUSES_WITH_COURIER   // estados que exigen repartidor
USER_DOCUMENT_TYPES  = { ID_CARD, DRIVER_LICENSE, PROOF_OF_ADDRESS }
DELIVERY_PROOF_TYPES = { DELIVERY_PHOTO, SIGNED_RECEIPT }   // DEFAULT_DELIVERY_PROOF_TYPE = DELIVERY_PHOTO
MAX_DOCUMENTS_PER_ENTITY = 10    // archivos por usuario o por entrega
HTTP_STATUS     = { OK, CREATED, NO_CONTENT, BAD_REQUEST, FORBIDDEN, NOT_FOUND, CONFLICT, PAYLOAD_TOO_LARGE, INTERNAL_SERVER_ERROR, SERVICE_UNAVAILABLE }
PAGINATION      = { DEFAULT_LIMIT, MAX_LIMIT }
MOCKS           = { DEFAULT_QTY, MAX_QTY, EMAIL_DOMAIN, PASSWORD, RANDOM_ROLES, DATASET }
```

Los modelos usan `Object.values(...)` de estas constantes para definir los `enum`, así el esquema y la lógica nunca se desincronizan. Los generadores de mocks también toman de acá roles, estados y prioridades: no hay strings de dominio escritos a mano.
