# Módulo de mocking — `/api/mocks`

Genera **usuarios (clientes), repartidores, pedidos y entregas** con [Faker](https://fakerjs.dev/) respetando los modelos reales y las constantes del dominio. Hay dos tipos de endpoints:

- **`GET`** → solo **devuelven** datos simulados. No escriben nada en la base.
- **`POST` / `DELETE`** → **insertan** (o limpian) datos de prueba en MongoDB.

Es una herramienta de desarrollo y testing: **con `NODE_ENV=production` no se monta** y todas sus rutas responden `404` (ver [Endpoints internos en producción](produccion-y-docker.md#endpoints-internos-en-producción)).

## Endpoints que solo devuelven datos (no guardan)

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

## Endpoints que insertan en MongoDB

| Método | Ruta                       | Query                                                      | Respuesta (`payload`) |
| ------ | -------------------------- | ---------------------------------------------------------- | --------------------- |
| POST   | `/api/mocks/seed`          | `users` (def. 10), `couriers` (def. 3), `orders` (def. 20) | `{ insertados: { users, couriers, orders, deliveries } }` |
| POST   | `/api/mocks/seed/users`    | `qty`, `role` opcional                                     | `{ insertados: 10, coleccion: "users" }` |
| POST   | `/api/mocks/seed/couriers` | `qty`                                                      | `{ insertados: 3, coleccion: "users", rol: "COURIER" }` |
| POST   | `/api/mocks/seed/orders`   | `qty`                                                      | `{ insertados: 5, coleccion: "orders", entregas: 5 }` |
| DELETE | `/api/mocks/seed`          | —                                                          | `{ eliminados: { users, orders, deliveries } }` |

## Cómo usar la carga de datos de prueba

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

## Carga controlada

- `qty` (y `users`, `couriers`, `orders`) debe ser un entero entre 1 y `MOCKS.MAX_QTY` (100); si no, responde `400` con un código distinto según el motivo: `MOCK_INVALID_QUANTITY` (no es un entero), `MOCK_NEGATIVE_QUANTITY` (negativo) o `MOCK_QUANTITY_OUT_OF_RANGE` (0 o más del máximo). `role` se valida contra `USER_ROLES` (`INVALID_ROLE`).
- Los endpoints de escritura responden **`403 MOCK_SEED_FORBIDDEN` si `NODE_ENV=production`**: es una segunda barrera, porque en producción el módulo ni siquiera se monta.
- Si MongoDB falla durante la carga, responde `500 MOCK_SEED_FAILED` y deshace lo que esa carga haya llegado a insertar. Ver [cómo probar los casos inválidos](errores.md#cómo-probar-los-casos-inválidos).
- Todos los usuarios de prueba usan el dominio `@shipnow.test` (`MOCKS.EMAIL_DOMAIN`). `POST /seed/orders` solo usa usuarios de prueba, y `DELETE /seed` borra solo esos usuarios, sus pedidos y sus entregas.
- Los emails llevan un sufijo aleatorio para no chocar con el índice único.
- La inserción usa `insertMany`, que corre las validaciones de los esquemas de Mongoose (enums, `required`, etc.).

## Reglas de consistencia de los datos generados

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

## Cómo se reparte por capas

```
mocks.router.js     → solo path → método del controller
mock.controller.js  → lee query params, llama al service, elige 200/201
mock.service.js     → valida qty/rol, bloquea producción, arma las relaciones, decide qué insertar
                      y lanza los errores del dominio (cantidad inválida, falla de generación o de carga)
mocks/*.mock.js     → generadores puros con Faker (no conocen Express ni Mongoose)
*.repository.js     → insertMany / deleteMany / búsqueda de ids
*.model.js          → esquemas que validan lo que se inserta
```

---

[← Volver al README](../README.md)
