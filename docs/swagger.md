# Documentación de la API (Swagger)

La API se documenta con **OpenAPI 3** y se puede consultar y probar desde el navegador con Swagger UI.

| Ruta                                   | Qué devuelve |
| -------------------------------------- | ------------ |
| **`GET /api/docs`**                    | Swagger UI: documentación interactiva, con "Try it out" para ejecutar cada endpoint |
| `GET /api/docs.json`                   | La especificación OpenAPI en JSON (para importarla en Postman, Insomnia, etc.) |

Con el servidor levantado (`npm run dev`, ver [Cómo correrlo localmente](../README.md#instalación-y-ejecución-local)), abrir **[http://localhost:8080/api/docs](http://localhost:8080/api/docs)**. Si en `.env` se usa otro `PORT`, la ruta es la misma con ese puerto: el servidor que figura en la documentación es `PUBLIC_URL` o, si no está definida, `http://localhost:<PORT>`. En producción la documentación no incluye los endpoints internos (Mocks y Logger), y se puede apagar con `SWAGGER_ENABLED=false` (ver [Endpoints internos en producción](produccion-y-docker.md#endpoints-internos-en-producción)).

## Qué está documentado

La información general (nombre, versión tomada del `package.json`, descripción, propósito y servidor local) está al principio de la página. Los endpoints están agrupados por **tags**:

| Tag          | Endpoints | Notas |
| ------------ | --------- | ----- |
| `Users`      | `GET/POST /api/users`, `GET/PUT/DELETE /api/users/{uid}`, `PATCH /api/users/{uid}/role` | Alta, edición, cambio de rol y baja |
| `Orders`     | `GET/POST /api/orders`, `GET /api/orders/{oid}`, `PATCH /api/orders/{oid}/status` | Alta, consulta con filtros por estado y prioridad, y cambio de estado |
| `Deliveries` | `GET/POST /api/deliveries`, `GET/PUT/DELETE /api/deliveries/{did}`, `PATCH /api/deliveries/{did}/status`, `GET /api/deliveries/tracking/{trackingCode}` | CRUD de envíos, seguimiento público y transiciones de estado |
| `Uploads`    | `POST/GET /api/users/{uid}/documents`, `GET /api/users/{uid}/documents/{docId}/file`, `POST/GET /api/deliveries/{did}/proofs`, `GET /api/deliveries/{did}/proofs/{proofId}/file` | Cargas como `multipart/form-data`: campo del archivo, `documentType` con sus valores, tipos y tamaño aceptados, respuesta y errores |
| `Mocks`      | `GET /api/mocks/{users,couriers,orders,deliveries}`, `POST /api/mocks/seed`, `POST /api/mocks/seed/{users,couriers,orders}`, `DELETE /api/mocks/seed` | Separa lo que solo genera datos (GET) de lo que escribe en MongoDB (POST/DELETE). No figura en producción |
| `Logger`     | `GET /api/loggerTest` | Aclarado como herramienta de validación, no funcionalidad de negocio. No figura en producción |
| `Products`   | `GET/POST /api/products`, `GET/PUT/DELETE /api/products/{pid}` | Catálogo |
| `Health`     | `GET /api/health` | Estado de la API (health check): `200` o `503` sin conexión a MongoDB |

Cada endpoint indica método, ruta, descripción, parámetros de ruta y de query, body esperado (si lleva), la respuesta exitosa con su schema y **todas las respuestas de error que puede devolver**, con un ejemplo por cada `code` posible (por ejemplo, el `400` de `POST /api/users` muestra `MISSING_REQUIRED_FIELDS`, `INVALID_FIELD_TYPE`, los tres `VALIDATION_ERROR` e `INVALID_JSON`).

**Schemas reutilizables** (`components/schemas`): `User`, `Order`, `OrderItem`, `Delivery`, `Product`, `SuccessResponse`, `ErrorResponse` (con el enum `ErrorCode` del diccionario), `PaginatedResult`, los bodies de entrada (`UserCreate`, `UserUpdate`, `UserRoleChange`, `ProductCreate`, `ProductUpdate`), los datos simulados (`MockUser`, `MockOrder`, `MockDelivery`…), los resultados de la carga de mocks y del logger, y los de archivos (`StoredFile`, `UserDocument`, `DeliveryProof` y los bodies multipart `UserDocumentUpload` y `DeliveryProofUpload`). Además hay **parámetros**, **respuestas de error** (`UserNotFound`, `MockSeedForbidden`, `InternalServerError`…) y **ejemplos de error** reutilizables.

Los errores documentados son los del [diccionario de errores](errores.md#diccionario-de-errores), con el mismo `code`, status, `message` y `details` que devuelve la API: datos inválidos (`400`), recurso no encontrado (`404`), conflictos (`409`), cantidad inválida en mocks (`MOCK_INVALID_QUANTITY`, `MOCK_NEGATIVE_QUANTITY`, `MOCK_QUANTITY_OUT_OF_RANGE`), estado inválido en pedidos y entregas (`INVALID_STATUS`), carga deshabilitada en producción (`403`) y error interno (`500`). La API **no tiene autenticación**, así que no hay respuestas `401`.

## Cómo está organizado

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

## Aclaraciones para probar los endpoints desde Swagger

- **Orden sugerido**: primero `POST /api/mocks/seed` (tag `Mocks`) para tener datos; después `GET /api/orders` o `GET /api/deliveries` y copiar un `_id` para probar los endpoints `/{oid}` y `/{did}`. Al terminar, `DELETE /api/mocks/seed` borra solo los datos de prueba.
- Los endpoints de carga de mocks **no reciben body**: las cantidades van como parámetros de query (`qty`, o `users`, `couriers` y `orders` en `/seed`), cada una entre 1 y 100.
- Con `NODE_ENV=production` el módulo de mocks no existe (`404`) ni figura en la documentación. Para probarlo, levantar el servidor con `NODE_ENV=development`.
- Swagger UI valida en el navegador que los parámetros numéricos sean enteros, así que no deja enviar `qty=abc` o `qty=2.5`. Para ver `MOCK_INVALID_QUANTITY` se puede usar `curl` (ver [Cómo probar los casos inválidos](errores.md#cómo-probar-los-casos-inválidos)); los negativos (`-5`) y fuera de rango (`0`, `1000`) sí se pueden probar desde Swagger.
- Los filtros de estado, prioridad y rol son texto libre (aceptan minúsculas), así que también se pueden probar valores inválidos como `status=volando`.
- Un id con formato inválido (por ejemplo `123`) responde `404`, igual que uno inexistente.
- `DELETE /api/users/{uid}`, `DELETE /api/products/{pid}` y `DELETE /api/deliveries/{did}` responden `204` sin body.
- En los `POST` del tag `Uploads`, Swagger UI muestra un selector de archivo y un desplegable para `documentType` (ver [Cómo probar la carga](archivos.md#cómo-probar-la-carga)).
- Fuera de producción, los errores con causa técnica (`500`, `INVALID_JSON`) agregan `details.cause`; en producción `details` no la incluye.

---

[← Volver al README](../README.md)
