# Testing

Suite de **tests funcionales** que prueba la API de punta a punta: cada test hace una request HTTP real a la app de Express y valida el status, la estructura del body y los datos importantes de la respuesta, tanto en los casos exitosos como en los errores esperados.

## Herramientas

| Herramienta | Para qué se usa |
| ----------- | --------------- |
| **[Mocha](https://mochajs.org/)** | Organiza y ejecuta los tests (`describe` / `it`) y los hooks de preparación y limpieza (`before`, `beforeEach`, `after`) |
| **[Chai](https://www.chaijs.com/)** | Validaciones con `expect` (status, claves del body, valores) |
| **[Supertest](https://github.com/ladjs/supertest)** | Hace las requests HTTP contra la app de Express sin levantar el servidor a mano |

Las tres están en `devDependencies`: no se instalan en producción.

## Cómo ejecutar los tests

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
  231 passing (4s)
```

Para correr una parte: `npm test -- --grep "POST /api/orders"` filtra por el nombre del `describe` o del `it`.

## Entorno de testing separado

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

## La app separada del servidor

`src/app.js` crea y configura Express y lo exporta, sin llamar a `listen`. `src/server.js` es el único que conecta a MongoDB y abre el puerto. Los tests importan solo la app:

```js
// tests/helpers/api.js
import request from 'supertest';
import app from '../../src/app.js';

export const api = request(app); // Supertest la levanta en un puerto temporal para cada request
```

## Qué está cubierto

231 tests, con al menos un caso exitoso y uno de error por endpoint:

| Archivo | Endpoints | Casos exitosos | Errores validados |
| ------- | --------- | -------------- | ----------------- |
| `users.test.js` | `GET/POST /api/users`, `GET/PUT/DELETE /api/users/:uid`, `PATCH /api/users/:uid/role` | listado paginado sin contraseñas, filtro por rol, alta (rol `USER`, contraseña hasheada), edición, cambio de rol, baja | `INVALID_ROLE`, `USER_NOT_FOUND` (inexistente y formato inválido), `MISSING_REQUIRED_FIELDS`, `INVALID_FIELD_TYPE`, `VALIDATION_ERROR` (email, contraseña, edad), `USER_EMAIL_ALREADY_REGISTERED`, `PAYLOAD_TOO_LARGE`, `NO_FIELDS_TO_UPDATE`, `BLANK_REQUIRED_FIELDS`, `LAST_ADMIN_REQUIRED`, `USER_DELETE_NOT_ALLOWED` |
| `orders.test.js` | `GET/POST /api/orders`, `GET /api/orders/:oid`, `PATCH /api/orders/:oid/status` | listado con cliente populado, filtros, paginación, alta con código y total calculados, consulta del pedido creado, cancelación, avance de estado que actualiza la entrega | `INVALID_STATUS`, `INVALID_PRIORITY`, `ORDER_NOT_FOUND`, `MISSING_REQUIRED_FIELDS` (body vacío y dirección incompleta), `VALIDATION_ERROR` (sin ítems, cantidad, precio, cliente que no es `USER`), `INVALID_FIELD_TYPE`, `USER_NOT_FOUND`, `INVALID_JSON`, `ORDER_STATUS_TRANSITION_NOT_ALLOWED`, `ORDER_COURIER_REQUIRED` |
| `flow.test.js` | Todos los del flujo principal, sobre la app con las opciones de producción | **flujo completo de un envío**, solo con la API: alta de cliente y repartidor, pedido, envío, asignación, salida, comprobante, entrega y seguimiento | no saltear estados, no modificar ni eliminar un envío entregado |
| `deliveries.test.js` | `GET/POST /api/deliveries`, `GET/PUT/DELETE /api/deliveries/:did`, `PATCH /api/deliveries/:did/status`, `GET /api/deliveries/tracking/:trackingCode` | listado con pedido y repartidor populados, filtro por estado, alta con y sin repartidor, asignación y cambio de repartidor, estado sincronizado con el pedido, seguimiento sin datos personales, baja | `INVALID_STATUS`, `MISSING_REQUIRED_FIELDS`, `INVALID_FIELD_TYPE`, `BLANK_REQUIRED_FIELDS`, `NO_FIELDS_TO_UPDATE`, `VALIDATION_ERROR` (fecha y rol del repartidor), `ORDER_NOT_FOUND`, `USER_NOT_FOUND`, `DELIVERY_NOT_FOUND`, `DELIVERY_ALREADY_EXISTS`, `DELIVERY_ORDER_NOT_PENDING`, `DELIVERY_STATUS_TRANSITION_NOT_ALLOWED`, `DELIVERY_UPDATE_NOT_ALLOWED`, `DELIVERY_DELETE_NOT_ALLOWED`, `ORDER_COURIER_REQUIRED` |
| `products.test.js` | `GET/POST /api/products`, `GET/PUT/DELETE /api/products/:pid` | catálogo, alta con estado derivado del stock, edición, baja lógica | `INVALID_STATUS`, `PRODUCT_NOT_FOUND`, `MISSING_REQUIRED_FIELDS`, `INVALID_FIELD_TYPE`, `VALIDATION_ERROR`, `PRODUCT_CODE_ALREADY_EXISTS`, `NO_FIELDS_TO_UPDATE` |
| `mocks.test.js` | `GET /api/mocks/{users,couriers,orders,deliveries}`, `POST /api/mocks/seed`, `POST /api/mocks/seed/{users,couriers,orders}`, `DELETE /api/mocks/seed` | generación con la cantidad y el rol pedidos (sin escribir en la base), relaciones entre pedidos, clientes, entregas y repartidores, carga en MongoDB, limpieza que conserva los datos reales | `MOCK_INVALID_QUANTITY` (texto, decimal, repetido), `MOCK_NEGATIVE_QUANTITY`, `MOCK_QUANTITY_OUT_OF_RANGE` (0 y 1000), `INVALID_ROLE`, `MOCK_SEED_REQUIREMENTS_NOT_MET` |
| `uploads.test.js` | `POST/GET /api/users/:uid/documents`, `GET /api/users/:uid/documents/:docId/file`, `POST/GET /api/deliveries/:did/proofs`, `GET /api/deliveries/:did/proofs/:proofId/file` | carga de PDF, JPG y PNG con los metadatos guardados y el archivo en disco con el mismo contenido, tipo de documento en minúsculas, tipo de comprobante por defecto, varios documentos por usuario, listado, **descarga con el nombre original y exactamente el contenido que se subió (byte a byte)**, borrado de los archivos al eliminar el usuario, la entrega o los mocks, tope de 10 archivos aun con cargas simultáneas | `FILE_REQUIRED` (sin archivo y con body JSON), `INVALID_FILE_TYPE` (GIF, extensión que no coincide, texto con nombre y tipo de PDF, PNG renombrado a `.jpg`, archivo vacío), `FILE_TOO_LARGE`, `UNEXPECTED_FILE_FIELD` (otro campo y dos archivos), `INVALID_DOCUMENT_TYPE` (inexistente y ausente), `USER_NOT_FOUND`, `DELIVERY_NOT_FOUND`, `DOCUMENT_NOT_FOUND` (id ajeno y archivo borrado del disco), `DOCUMENT_LIMIT_REACHED`. En cada error se comprueba que **no quedó ningún archivo** en `uploads/test/` |
| `logger.test.js` | `GET /api/loggerTest` | niveles registrados y omitidos con `NODE_ENV=test`; qué va a `combined.log` y qué a `error.log` | `ROUTE_NOT_FOUND` (método inexistente) |
| `docs.test.js` | `GET /api/docs/`, `GET /api/docs.json` | Swagger UI responde HTML; la spec tiene versión, tags y los endpoints principales; las cargas están documentadas como `multipart/form-data` con el campo del archivo | `ROUTE_NOT_FOUND` (método inexistente) |
| `app.test.js` | `GET /api/health`, rutas inexistentes | health check con estado, entorno, uptime, hora y conexión a MongoDB, sin datos sensibles; sin header `X-Powered-By` | `ROUTE_NOT_FOUND` (dentro y fuera de `/api`), `BAD_REQUEST` (URL mal codificada) |
| `production.test.js` | La app con las opciones de producción | endpoints del negocio y health disponibles, Swagger sin rutas ni tags internos | `ROUTE_NOT_FOUND` en mocks y logger, y en Swagger con `SWAGGER_ENABLED=false` |
| `config.test.js` | Variables de entorno (sin requests) | valores por defecto y opcionales | cada variable obligatoria que falta y cada valor inválido |

**Qué valida cada test.** No alcanza con que el endpoint responda:

- Éxito: status, `{ status: 'success', payload }` y las propiedades del payload (claves del recurso, valores calculados como el `total` o el `code`, que un usuario nunca traiga `password`, la estructura de la paginación…).
- Error: status, el formato del módulo de errores `{ status: 'error', code, message, details }`, el `code` interno y el contenido de `details` (campos faltantes, valor recibido, valores permitidos…). El helper `expectError` además comprueba que el status coincida con el que define el **diccionario de errores** para ese `code`.

**Coherencia con Swagger** (`docs.test.js`), comprobada automáticamente a partir de la spec:

- El enum `ErrorCode` documentado tiene exactamente los códigos del diccionario de errores.
- Cada ejemplo de error documentado usa el status HTTP que el diccionario le asigna a su `code` (por ejemplo, que `ORDER_NOT_FOUND` figure como `404`).
- **Cada endpoint documentado existe y responde uno de los status que figuran en su documentación** (por ejemplo, `GET /api/orders/{oid}` con un id inexistente responde `404`, como dice Swagger).

**Lo que no se cubre**, porque depende de condiciones que no se reproducen con la app en modo test: los `500` por caída de MongoDB o del disco (`INTERNAL_SERVER_ERROR`, `MOCK_SEED_FAILED`, `MOCK_CLEAR_FAILED`, `MOCK_GENERATION_FAILED`, `FILE_UPLOAD_FAILED`) y el `403 MOCK_SEED_FORBIDDEN`, que solo ocurre con `NODE_ENV=production`.

## Datos de prueba y limpieza

- **Datos controlados**: ningún test depende de datos cargados a mano. Cada test crea lo que necesita con los helpers de `tests/helpers/fixtures.js` (por ejemplo, un cliente válido antes de crear un pedido), que usan los generadores del módulo de mocks: todos los usuarios tienen email `@shipnow.test`.
- **Repetibles**: Faker usa una semilla fija (`tests/setup.js`), así que los datos generados son los mismos en cada corrida.
- **Limpieza**: cada grupo vacía la base de testing en un `beforeEach` (cada test arranca de cero) y de nuevo en el `after` del grupo; `tests/setup.js` también la vacía al empezar y al terminar la suite. Se usa `deleteMany` sobre cada colección para conservar los índices (como el de email único). Lo mismo con los archivos: `uploads/test/` se borra antes de cada test de carga y al terminar la suite, así **ningún archivo subido durante las pruebas queda en el proyecto**.
- **Archivos de prueba en memoria**: los PDF, JPG, PNG y GIF (con la firma real de su tipo), los archivos con contenido falso y el de más de 5 MB se arman con `Buffer` en `tests/helpers/uploads.js` y se envían con `.attach()` de Supertest. No hay archivos de prueba en el repositorio.
- **Independientes del orden**: como cada test prepara sus propios datos sobre una base vacía, la suite pasa igual corrida dos veces seguidas, en otro orden o archivo por archivo.

## Organización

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
├── flow.test.js          # flujo completo de un envío, de punta a punta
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

---

[← Volver al README](../README.md)
