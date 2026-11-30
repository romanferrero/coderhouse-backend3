# ShipNow API

API REST para una empresa de envíos. Gestiona **usuarios** (clientes, repartidores y administradores), **productos**, **pedidos** y **envíos**: un cliente hace un pedido, se crea su envío, se le asigna un repartidor, se sigue por código y se cierra con un comprobante de entrega.

Es un backend completo: arquitectura por capas, manejo centralizado de errores, logging con Winston, documentación con Swagger, tests funcionales, carga de archivos con Multer, datos de prueba con Faker y ejecución con Docker.

> Entrega final — Backend III (Coderhouse).

**Inicio rápido** (solo hace falta Docker):

```bash
git clone https://github.com/romanferrero/coderhouse-backend3.git
cd coderhouse-backend3
docker compose up -d --build
```

API en [http://localhost:8080/api/health](http://localhost:8080/api/health) y documentación en **[http://localhost:8080/api/docs](http://localhost:8080/api/docs)**.

## Contenido

- [Tecnologías](#tecnologías)
- [Arquitectura](#arquitectura)
- [Variables de entorno](#variables-de-entorno)
- [Instalación y ejecución local](#instalación-y-ejecución-local)
- [Docker](#docker)
- [Tests](#tests)
- [Swagger](#swagger)
- [Endpoints principales](#endpoints-principales)
- [Errores](#errores)
- [Logs](#logs)
- [Uploads](#uploads)
- [Endpoints internos](#endpoints-internos)
- [Qué no se sube al repositorio](#qué-no-se-sube-al-repositorio)

**Documentación detallada**, en [`docs/`](docs): [arquitectura](docs/arquitectura.md) · [endpoints](docs/endpoints.md) · [errores](docs/errores.md) · [logging](docs/logging.md) · [swagger](docs/swagger.md) · [testing](docs/testing.md) · [mocks](docs/mocks.md) · [archivos](docs/archivos.md) · [producción y Docker](docs/produccion-y-docker.md)

## Tecnologías

- Node.js ≥ 20 (ES Modules)
- Express 5
- MongoDB + Mongoose
- dotenv
- bcryptjs (hash de contraseñas)
- @faker-js/faker (datos simulados, locale español)
- winston (logging con rotación de archivos)
- swagger-jsdoc + swagger-ui-express (documentación OpenAPI 3 interactiva)
- multer (carga de archivos `multipart/form-data`)
- Mocha + Chai + Supertest (tests funcionales, solo en desarrollo)
- Docker + Docker Compose (imagen `node:22-alpine`)

## Arquitectura

```
HTTP → Router → Controller → Service → Repository → Model (Mongoose) → MongoDB
                    │            │
                    │            └─ throw new UserNotFoundError(id)
                    └─ no lo atrapa: Express lo deriva → errorHandler → respuesta JSON
```

| Capa | Carpeta | Responsabilidad |
| ---- | ------- | --------------- |
| Router | `src/routes/` | Asocia cada ruta con su método del controller. Nada más |
| Controller | `src/controllers/` | Lee la request, llama al service y elige el status de éxito |
| Service | `src/services/` | Reglas de negocio y validaciones. No conoce Express ni Mongoose |
| Repository | `src/repositories/` | El único que consulta MongoDB (filtros, proyecciones, paginación) |
| Model | `src/models/` | Esquemas, validaciones e índices de Mongoose |

Elegí esta división para que cada cambio tenga un solo lugar: cómo se guardan los datos es del repository y qué se hace con ellos es del service. La estructura de carpetas, las decisiones y las constantes están en [docs/arquitectura.md](docs/arquitectura.md).

## Variables de entorno

Un archivo por entorno, a partir de su plantilla: `.env` (`.env.example`), `.env.test` (`.env.test.example`) y `.env.production` (`.env.production.example`). Ninguno se versiona.

| Variable | Obligatoria | Descripción | Ejemplo |
| -------- | :---------: | ----------- | ------- |
| `PORT` | Sí | Puerto del servidor HTTP (1–65535) | `8080` |
| `MONGODB_URI` | Sí | URI de conexión a MongoDB | `mongodb://localhost:27017/shipnow` |
| `NODE_ENV` | Sí | `development`, `production` o `test` | `development` |
| `LOG_LEVEL` | No | Nivel mínimo de logs. Por defecto, el del entorno | `info` |
| `LOG_CONSOLE` | No | Logs por consola en producción (`true`/`false`). Por defecto `false` | `true` |
| `PUBLIC_URL` | No | URL pública que muestra Swagger. Por defecto `http://localhost:<PORT>` | `https://api.mi-dominio.com` |
| `SWAGGER_ENABLED` | No | Publica `/api/docs` (`true`/`false`). Por defecto `true` | `true` |

Se leen y validan en un solo lugar (`src/config/env.config.js`).

### Si falta una variable

La app **no arranca** si falta o es inválida alguna variable crítica, y lo registra como `fatal` (consola y `logs/error.log`, en cualquier entorno) con el stack del error en las líneas siguientes. Por ejemplo, con `MONGODB_URI` vacía:

```
2026-10-14 18:25:30 [fatal]   No se pudo iniciar la aplicación: [config] Faltan variables de entorno obligatorias: MONGODB_URI. Revisá tu archivo .env (podés tomar .env.example como referencia) o las variables que le pasás al contenedor.
Error: [config] Faltan variables de entorno obligatorias: MONGODB_URI. Revisá tu archivo .env (podés tomar .env.example como referencia) o las variables que le pasás al contenedor.
    at fail (file:///.../src/config/env.config.js:21:9)
    at validateEnv (file:///.../src/config/env.config.js:48:5)
    ...
```

## Instalación y ejecución local

Requisitos: Node.js ≥ 20 y MongoDB corriendo.

```bash
git clone https://github.com/romanferrero/coderhouse-backend3.git
cd coderhouse-backend3
npm install
cp .env.example .env     # ya trae valores para un MongoDB local
npm run dev              # con recarga automática; npm start para el modo normal
```

Verificar con [http://localhost:8080/api/health](http://localhost:8080/api/health). Para tener datos con los que probar: `curl -X POST http://localhost:8080/api/mocks/seed`.

## Docker

**Con Docker Compose** (API + MongoDB, sin configurar nada). La API espera a que MongoDB esté sano antes de iniciar:

```bash
docker compose up -d --build                           # levantar
docker compose ps                                      # los dos servicios tienen que figurar (healthy)
docker compose exec api tail -f logs/combined.log      # ver los logs
docker compose down                                    # detener (con -v borra también los datos)
```

**Solo la imagen**, contra un MongoDB propio:

```bash
docker build -t shipnow-api .
cp .env.production.example .env.production             # completar MONGODB_URI
docker run -d --name shipnow-api -p 8080:8080 --env-file .env.production \
  -v shipnow-logs:/app/logs -v shipnow-uploads:/app/uploads shipnow-api
```

La API escucha en el puerto `8080`. El `Dockerfile` es multi-stage, no incluye las dependencias de desarrollo, corre con un usuario sin privilegios y tiene `HEALTHCHECK`. El contenedor corre en modo producción: no tiene los endpoints de mocks, así que los datos se cargan con la API. Más detalle (cada paso del Dockerfile, bind mounts, performance) en [docs/produccion-y-docker.md](docs/produccion-y-docker.md).

## Tests

```bash
cp .env.test.example .env.test
npm install --include=dev
npm test
```

231 tests funcionales con Mocha, Chai y Supertest, sobre una base independiente (`shipnow_test`) que se vacía en cada test; si `MONGODB_URI` no apunta a una base de testing, la suite se corta antes de borrar nada. `tests/flow.test.js` recorre el flujo completo de un envío de punta a punta. Qué cubre cada archivo: [docs/testing.md](docs/testing.md).

## Swagger

Interactiva en **[http://localhost:8080/api/docs](http://localhost:8080/api/docs)** y en JSON en `/api/docs.json`. Documenta todos los endpoints, con sus schemas y un ejemplo de cada error. Un test comprueba que cada ruta documentada existe y responde un status documentado. Ver [docs/swagger.md](docs/swagger.md).

## Endpoints principales

Todos los listados son paginados (`page`, `limit`, máximo 100). La referencia completa está en Swagger y en [docs/endpoints.md](docs/endpoints.md).

| Recurso | Endpoints |
| ------- | --------- |
| **Usuarios** `/api/users` | `GET /` · `POST /` · `GET /:uid` · `PUT /:uid` · `PATCH /:uid/role` · `DELETE /:uid` |
| Documentos del usuario | `POST /:uid/documents` · `GET /:uid/documents` · `GET /:uid/documents/:docId/file` |
| **Productos** `/api/products` | `GET /` · `POST /` · `GET /:pid` · `PUT /:pid` · `DELETE /:pid` |
| **Pedidos** `/api/orders` | `GET /` · `POST /` · `GET /:oid` · `PATCH /:oid/status` |
| **Envíos** `/api/deliveries` | `GET /` · `POST /` · `GET /:did` · `PUT /:did` · `PATCH /:did/status` · `DELETE /:did` |
| Seguimiento | `GET /tracking/:trackingCode` |
| Comprobantes del envío | `POST /:did/proofs` · `GET /:did/proofs` · `GET /:did/proofs/:proofId/file` |
| **Health check** | `GET /api/health` |
| **Mocks** `/api/mocks` (no en producción) | `GET /users` · `/couriers` · `/orders` · `/deliveries` · `POST /seed` · `DELETE /seed` |
| **Logger** (no en producción) | `GET /api/loggerTest` |

Flujo principal de un envío:

```
POST /api/orders                      pedido PENDING
POST /api/deliveries                  envío WAITING_COURIER, con código de seguimiento
PUT  /api/deliveries/:did             { courier }              → envío y pedido ASSIGNED
PATCH /api/deliveries/:did/status     { status: IN_TRANSIT }   → envío y pedido IN_TRANSIT
POST /api/deliveries/:did/proofs      comprobante (multipart)
PATCH /api/deliveries/:did/status     { status: DELIVERED }    → envío y pedido DELIVERED
GET  /api/deliveries/tracking/:code   seguimiento público, en cualquier momento
```

## Errores

Todo error termina en un único middleware (`errorHandler`) y responde con la misma forma:

```json
{
  "status": "error",
  "code": "DELIVERY_STATUS_TRANSITION_NOT_ALLOWED",
  "message": "Una entrega ASSIGNED no puede pasar a DELIVERED. Estados posibles: IN_TRANSIT, CANCELLED.",
  "details": { "from": "ASSIGNED", "to": "DELIVERED", "allowed": ["IN_TRANSIT", "CANCELLED"] }
}
```

El diccionario con todos los códigos está en [docs/errores.md](docs/errores.md).

## Logs

- `logs/error.log`: solo `error` y `fatal`. `logs/combined.log`: actividad general. Rotan por tamaño.
- La consola es **solo para desarrollo**. En producción se puede habilitar con `LOG_CONSOLE=true`; si no, por consola sale únicamente lo `fatal`, para que se vea por qué la app no pudo arrancar.
- Los archivos generados no se suben al repositorio. Niveles y detalle: [docs/logging.md](docs/logging.md).

## Uploads

- Documentos de usuario y comprobantes de entrega: PDF, JPG o PNG de hasta 5 MB, validados por extensión, tipo y contenido real (primeros bytes), y hasta 10 por usuario o envío.
- El archivo se guarda en `uploads/` con un nombre generado por el servidor; en MongoDB van solo sus metadatos. Se borra junto con su usuario o envío, y si la carga falla no queda ningún archivo suelto.
- `uploads/` no se versiona ni entra en la imagen: se crea sola. En Docker se monta como volumen, porque el disco del contenedor es efímero. Detalle: [docs/archivos.md](docs/archivos.md).

## Endpoints internos

`/api/mocks` y `/api/loggerTest` son herramientas de desarrollo: con `NODE_ENV=production` no se montan (`404`) ni figuran en Swagger. Swagger sí queda disponible y se apaga con `SWAGGER_ENABLED=false`. El criterio completo está en [docs/produccion-y-docker.md](docs/produccion-y-docker.md#endpoints-internos-en-producción) y el módulo de datos de prueba en [docs/mocks.md](docs/mocks.md).

## Qué no se sube al repositorio

`node_modules/`, los `.env` reales, `logs/` (salvo `.gitkeep`), `uploads/`, `coverage/` y archivos temporales. Todo está en `.gitignore` y en `.dockerignore`.
