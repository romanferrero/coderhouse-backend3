# Manejo de errores

Ninguna ruta ni controller arma respuestas de error: todo error termina en el middleware global `errorHandler`, que es el único punto de la API que responde ante una falla.

## Estructura de la respuesta de error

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

## Las tres piezas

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

Cada error que pasa por el middleware queda registrado con el logger: los `4xx` como `warning` y los `5xx` como `error`, con el stack de la causa original (ver [Logging](logging.md)). La causa técnica (por ejemplo, el mensaje del driver de MongoDB) se agrega en `details.cause` solo fuera de producción; con `NODE_ENV=production` nunca se expone.

## Diccionario de errores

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
| `DELIVERY_NOT_FOUND`             | 404  | Entrega inexistente (por id o por código de seguimiento) |
| `DELIVERY_ALREADY_EXISTS`        | 409  | Se quiere crear la entrega de un pedido que ya tiene una |
| `DELIVERY_ORDER_NOT_PENDING`     | 409  | Se quiere crear la entrega de un pedido que no está `PENDING` |
| `DELIVERY_STATUS_TRANSITION_NOT_ALLOWED` | 409 | La entrega no puede pasar a ese estado (ej. `ASSIGNED` → `DELIVERED`) |
| `DELIVERY_UPDATE_NOT_ALLOWED`    | 409  | La entrega ya terminó, o se quiere cambiar el repartidor de una que ya salió |
| `DELIVERY_DELETE_NOT_ALLOWED`    | 409  | Se quiere eliminar una entrega en curso o ya entregada |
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
| `USER_DELETE_NOT_ALLOWED`        | 409  | Se intenta eliminar a un cliente con pedidos en curso o a un repartidor con envíos en curso |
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

## Cómo probar los casos inválidos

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

---

[← Volver al README](../README.md)
