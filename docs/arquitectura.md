# Arquitectura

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
├── services/              # lógica y reglas de negocio (incluye mock, document y health)
├── repositories/          # único lugar que usa Mongoose (consultas, filtros, proyecciones)
├── models/                # solo esquemas de Mongoose (user, product, order, delivery y los metadatos de archivos)
├── mocks/                 # generadores de datos simulados (funciones puras con Faker)
├── routes/                # path → método del Controller; index.js monta las rutas internas solo fuera de producción
├── errors/                # diccionario de errores, AppError y errores personalizados del dominio
├── middlewares/           # errorHandler (único lugar que arma respuestas de error) y requestLogger
├── logger/                # configuración única de Winston (niveles, formato, transports, rotación)
├── docs/                  # documentación OpenAPI: configuración de Swagger, paths y components en YAML
├── db/                    # conexión a MongoDB
├── utils/                 # paginación, rutas de archivos, códigos, helpers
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
- Los **Services** detectan los casos inválidos y lanzan un error personalizado del dominio; el middleware `errorHandler` es el único que lo convierte en respuesta (ver [Manejo de errores](errores.md)).
- Los Services rechazan con `400` los campos obligatorios vacíos o con solo espacios, tanto al crear como al actualizar (PUT).
- Los campos de texto tienen que llegar como string: un array u objeto (`{"email": ["ana@mail.com"]}`, `{"code": {"$ne": null}}`) responde `400 INVALID_FIELD_TYPE` antes de validar el formato o de consultar MongoDB.
- `process.env` solo se lee en `src/config/env.config.js`.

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
- **El envío y su pedido avanzan juntos**: `DeliveryService` valida sus reglas y delega el cambio en `OrderService`, el único que actualiza los dos. Las transiciones de la entrega se derivan de las del pedido. Solo un `COURIER` puede llevar un envío, y un envío terminado no se toca.
- **Todo usuario nuevo es `USER`**: el rol solo se cambia por `PATCH /:uid/role`, validado contra `USER_ROLES`.
- **Nunca se puede quedar el sistema sin administradores**: no se puede degradar ni eliminar al último `ADMIN`.
- **No se elimina a un usuario con trabajo en curso**: ni a un cliente con pedidos activos ni a un repartidor con envíos activos. Los entregados o cancelados no lo impiden.
- **Hash de contraseñas** con bcrypt antes de persistir.
- Validación de datos de entrada y *whitelist* de campos editables.

Con esta división, los Services reciben su Repository por constructor, así que se pueden testear con un repositorio falso sin levantar MongoDB.

## Constantes

`src/constants/index.js` concentra los valores del dominio en objetos congelados con `Object.freeze`, para no usar strings sueltos:

```js
USER_ROLES      = { ADMIN, USER, COURIER }
PRODUCT_STATUS  = { AVAILABLE, OUT_OF_STOCK, DISCONTINUED }
ORDER_STATUS    = { PENDING, ASSIGNED, IN_TRANSIT, DELIVERED, CANCELLED }
ORDER_STATUSES_FINAL             // DELIVERED y CANCELLED
ORDER_STATUS_TRANSITIONS         // a qué estados puede pasar un pedido desde cada estado
ORDER_PRIORITY  = { LOW, NORMAL, HIGH, URGENT }
DELIVERY_STATUS = { WAITING_COURIER, ASSIGNED, IN_TRANSIT, DELIVERED, CANCELLED }
DELIVERY_STATUS_BY_ORDER_STATUS  // estado de la entrega según el del pedido
ORDER_STATUS_BY_DELIVERY_STATUS  // el camino inverso
DELIVERY_STATUS_TRANSITIONS      // derivadas de ORDER_STATUS_TRANSITIONS
DELIVERY_STATUSES_WITH_COURIER   // estados que exigen repartidor
DELIVERY_STATUSES_ASSIGNABLE, DELIVERY_STATUSES_FINAL, DELIVERY_STATUSES_DELETABLE
MAX_DELIVERY_DAYS_BY_PRIORITY    // plazo de entrega según la prioridad
CODES           = { ORDER, TRACKING }   // formato de ORD-… y TRK-…
USER_DOCUMENT_TYPES  = { ID_CARD, DRIVER_LICENSE, PROOF_OF_ADDRESS }
DELIVERY_PROOF_TYPES = { DELIVERY_PHOTO, SIGNED_RECEIPT }   // DEFAULT_DELIVERY_PROOF_TYPE = DELIVERY_PHOTO
MAX_DOCUMENTS_PER_ENTITY = 10    // archivos por usuario o por entrega
HTTP_STATUS     = { OK, CREATED, NO_CONTENT, BAD_REQUEST, FORBIDDEN, NOT_FOUND, CONFLICT, PAYLOAD_TOO_LARGE, INTERNAL_SERVER_ERROR, SERVICE_UNAVAILABLE }
PAGINATION      = { DEFAULT_LIMIT, MAX_LIMIT }
MOCKS           = { DEFAULT_QTY, MAX_QTY, EMAIL_DOMAIN, PASSWORD, RANDOM_ROLES, DATASET }
```

Los modelos usan `Object.values(...)` de estas constantes para definir los `enum`, así el esquema y la lógica nunca se desincronizan. Los generadores de mocks también toman de acá roles, estados y prioridades: no hay strings de dominio escritos a mano.

---

[← Volver al README](../README.md)
