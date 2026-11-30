# Endpoints

Todas las respuestas tienen la forma `{ status: 'success', payload }` o `{ status: 'error', code, message, details }` (ver [Manejo de errores](errores.md)).

## Productos — `/api/products`

| Método | Ruta    | Descripción                                                                        |
| ------ | ------- | ---------------------------------------------------------------------------------- |
| GET    | `/`     | Lista productos. Query: `page`, `limit`, `category`, `status` (`AVAILABLE` por defecto u `OUT_OF_STOCK`) |
| GET    | `/:pid` | Obtiene un producto                                                                |
| POST   | `/`     | Crea un producto (`title`, `code`, `price`, `category` obligatorios; `description`, `stock` opcionales) |
| PUT    | `/:pid` | Actualiza campos de un producto                                                    |
| DELETE | `/:pid` | Baja lógica (pasa a `DISCONTINUED`)                                                |

## Usuarios — `/api/users`

| Método | Ruta         | Descripción                                                                   |
| ------ | ------------ | ----------------------------------------------------------------------------- |
| GET    | `/`          | Lista usuarios. Query: `page`, `limit`, `role`                                |
| GET    | `/:uid`      | Obtiene un usuario                                                            |
| POST   | `/`          | Registra un usuario (`first_name`, `last_name`, `email`, `password`; `age` opcional) |
| PUT    | `/:uid`      | Actualiza datos del usuario                                                   |
| PATCH  | `/:uid/role` | Cambia el rol (`{ "role": "ADMIN" }`, `"USER"` o `"COURIER"`)                 |
| DELETE | `/:uid`      | Elimina un usuario (y los archivos de sus documentos), si no tiene pedidos ni envíos en curso |
| POST   | `/:uid/documents` | Sube un documento (`multipart/form-data`, ver [Carga de archivos](archivos.md)) |
| GET    | `/:uid/documents` | Lista los documentos del usuario                                         |
| GET    | `/:uid/documents/:docId/file` | Descarga un documento                                        |

Roles válidos: `ADMIN`, `USER` (cliente) y `COURIER` (repartidor).

## Pedidos — `/api/orders`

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

## Entregas — `/api/deliveries`

| Método | Ruta    | Descripción                                                                        |
| ------ | ------- | ---------------------------------------------------------------------------------- |
| GET    | `/`     | Lista entregas con pedido y repartidor populados. Query: `page`, `limit`, `status` |
| GET    | `/tracking/:trackingCode` | Seguimiento público: estado y fechas, sin ids ni datos personales |
| GET    | `/:did` | Obtiene una entrega                                                                |
| POST   | `/`     | Crea el envío de un pedido `PENDING` (`order` obligatorio; `courier` y `estimatedAt` opcionales) |
| PUT    | `/:did` | Edita el repartidor (`courier`) y/o la fecha estimada (`estimatedAt`)              |
| PATCH  | `/:did/status` | Cambia el estado (`{ "status": "IN_TRANSIT" }`) junto con el de su pedido    |
| DELETE | `/:did` | Elimina un envío en `WAITING_COURIER` o `CANCELLED` (y sus comprobantes)           |
| POST   | `/:did/proofs` | Sube un comprobante (`multipart/form-data`, ver [Carga de archivos](archivos.md)) |
| GET    | `/:did/proofs` | Lista los comprobantes de la entrega                                        |
| GET    | `/:did/proofs/:proofId/file` | Descarga un comprobante                                       |

- El envío se crea en `WAITING_COURIER` o, si se indica repartidor, en `ASSIGNED`. La API genera el `trackingCode` (`TRK-XXXXXXXXXX`) y, si no se envía `estimatedAt`, la calcula según la prioridad del pedido (`URGENT` 1 día, `HIGH` 2, `NORMAL` 5, `LOW` 10).
- El repartidor tiene que tener rol `COURIER`. Se puede cambiar hasta que el envío sale; la fecha estimada, hasta que termina (`409 DELIVERY_UPDATE_NOT_ALLOWED`).
- Envío y pedido avanzan juntos: `WAITING_COURIER` → `ASSIGNED` / `CANCELLED`; `ASSIGNED` → `IN_TRANSIT` / `CANCELLED`; `IN_TRANSIT` → `DELIVERED`. Da lo mismo cambiar el estado desde `/deliveries` o desde `/orders`.

```bash
curl -X POST http://localhost:8080/api/deliveries -H "Content-Type: application/json" -d '{"order":"<oid>","courier":"<uid del repartidor>"}'
curl -X PATCH http://localhost:8080/api/deliveries/<did>/status -H "Content-Type: application/json" -d '{"status":"IN_TRANSIT"}'
curl http://localhost:8080/api/deliveries/tracking/TRK-XXXXXXXXXX
```

## Herramientas internas

| Método | Ruta              | Descripción |
| ------ | ----------------- | ----------- |
| GET    | `/api/health`     | Estado de la API: entorno, uptime, hora y conexión a MongoDB (ver [Health check](produccion-y-docker.md#health-check--get-apihealth)) |
| GET    | `/api/loggerTest` | Genera un log de cada nivel (ver [Endpoint de prueba](logging.md#endpoint-de-prueba--get-apiloggertest)). No existe en producción |
| GET    | `/api/docs`       | Documentación interactiva con Swagger UI (ver [Documentación de la API](swagger.md)) |
| GET    | `/api/docs.json`  | Especificación OpenAPI en JSON |

Ejemplo:

```bash
curl -X POST http://localhost:8080/api/products \
  -H "Content-Type: application/json" \
  -d '{"title":"Caja chica","code":"BOX-S","price":1500,"stock":10,"category":"embalaje"}'
```

---

[← Volver al README](../README.md)
