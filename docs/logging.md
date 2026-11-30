# Logging

ShipNow usa **[Winston](https://github.com/winstonjs/winston)** como logger centralizado, con rotación de archivos. No quedan `console.log` en el código: todo pasa por el logger.

## Configuración centralizada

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

## Niveles

| Nivel     | Prioridad | Para qué se usa en ShipNow |
| --------- | --------- | -------------------------- |
| `fatal`   | 0         | La app no puede arrancar (configuración inválida, falla en la conexión inicial a MongoDB) o una excepción o promesa que nadie capturó: se registra y la app se cierra en orden con código 1 |
| `error`   | 1         | Errores inesperados del servidor (`5xx`, incluido `FILE_UPLOAD_FAILED`), falla al deshacer una carga de mocks, errores de la conexión a MongoDB, documento registrado sin su archivo en disco |
| `warning` | 2         | Errores esperados o de negocio (`4xx`): datos inválidos, cantidad inválida en mocks, pedido no encontrado, ruta inexistente, intento de subir un tipo de archivo no permitido o con un contenido que no coincide con su tipo; MongoDB desconectado; carga de mocks deshecha |
| `info`    | 3         | Eventos normales importantes: servidor iniciado, conexión a MongoDB, usuario registrado o eliminado, cambio de rol, producto creado o dado de baja, entrega creada, actualizada o eliminada, carga y limpieza de datos de prueba (pedidos creados), documento o comprobante subido (ver [Logging de las cargas](archivos.md#logging-de-las-cargas)) |
| `http`    | 4         | Una línea por request: método, ruta, status y duración (`requestLogger`) |
| `debug`   | 5         | Información de desarrollo: generación de datos simulados en `GET /api/mocks/*` |

Cada transport registra su nivel **y todos los más graves**. Por ejemplo, un transport en `info` registra `info`, `warning`, `error` y `fatal`.

## Comportamiento según el entorno

El nivel mínimo sale de `NODE_ENV` (la misma variable de entorno del Módulo 1):

| `NODE_ENV`    | Nivel mínimo | Qué se ve |
| ------------- | ------------ | --------- |
| `development` | `debug`      | Todo, en consola (con colores) y en archivos |
| `production`  | `info`       | `info`, `warning`, `error` y `fatal`, en los archivos. **La consola está apagada**, salvo los `fatal`, `LOG_CONSOLE=true` o una carpeta de logs sin permiso de escritura |
| `test`        | `warning`    | Solo advertencias y errores, y únicamente en los archivos de `logs/test/`: la consola queda en silencio para no mezclar los logs con la salida de Mocha, y los errores que provocan los tests no se mezclan con los de desarrollo |

La variable opcional **`LOG_LEVEL`** pisa el nivel del entorno (por ejemplo, `LOG_LEVEL=http` en producción para ver una línea por request mientras se investiga un problema). Un valor inválido no deja arrancar la app.

Además, en producción la respuesta de error nunca incluye `details.cause`: el detalle técnico queda solo en los logs.

## Archivos y rotación

| Archivo                   | Qué guarda | Rotación |
| ------------------------- | ---------- | -------- |
| `logs/error.log`          | Solo `error` y `fatal` | Por tamaño: al llegar a 5 MB pasa a `error1.log`, `error2.log`… y se conservan 5 archivos (el más reciente siempre es `error.log`) |
| `logs/combined.log`       | Actividad general: todos los logs desde el nivel mínimo del entorno | Por tamaño: al llegar a 20 MB pasa a `combined1.log`… y se conservan 5 archivos |

La carpeta `logs/` se resuelve desde la raíz del proyecto (no depende del directorio desde el que se ejecute `node`) y se crea sola si no existe. Con `NODE_ENV=test` los mismos archivos se escriben en **`logs/test/`**: cada `npm test` provoca errores a propósito (404, 400, el `fatal` de `/api/loggerTest`), y así no aparecen en el `error.log` de desarrollo.

## Qué se ignora en Git

```gitignore
*.log
logs/*
!logs/.gitkeep
uploads/
```

La carpeta `logs/` queda en el repositorio solo con un `.gitkeep` vacío. Los archivos que genera la app (`error.log`, `combined.log` y los rotados) no se suben.

## Endpoint de prueba — `GET /api/loggerTest`

Es una herramienta interna para validar la configuración, no una funcionalidad del negocio, y **no existe en producción** (responde `404`, ver [Endpoints internos en producción](produccion-y-docker.md#endpoints-internos-en-producción)). Genera un log de cada nivel (`debug`, `http`, `info`, `warning`, `error`, `fatal`) con el prefijo `[loggerTest]` y responde qué niveles se registraron según el entorno:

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
3. **`logs/combined.log`**: tiene todas las líneas que salieron por consola.
4. **Producción**: con `NODE_ENV=production` el endpoint no está montado. El nivel mínimo es `info`: `debug` y `http` no aparecen en los archivos (salvo que se cambie con `LOG_LEVEL`).

Otros eventos para ver en los logs:

```bash
curl "http://localhost:8080/api/mocks/users?qty=abc"           # warning: MOCK_INVALID_QUANTITY con el valor recibido
curl "http://localhost:8080/api/no-existe"                     # warning: ROUTE_NOT_FOUND
curl -X POST "http://localhost:8080/api/mocks/seed?orders=5"   # info: carga completa (pedidos creados)
```

Para ver un `fatal` real, arrancar con MongoDB apagado o con una variable de entorno inválida (ver [Si falta una variable](../README.md#si-falta-una-variable)). Igual que los errores `5xx` del `errorHandler`, el `fatal` del arranque lleva el stack en las líneas siguientes, para saber dónde falló:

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

## Cómo se reparte por capas

```
logger/logger.js                 → configuración única (niveles, formato, transports, rotación)
middlewares/requestLogger.js     → nivel http: una línea por request
middlewares/errorHandler.js      → warning para 4xx, error (con stack) para 5xx; la respuesta al cliente no cambia
server.js / db/connection.js     → arranque, conexión a MongoDB y sus cambios de estado; fatal si no puede iniciar o ante
                                   una excepción no capturada
services/*.service.js            → eventos del negocio (info) y de los mocks (debug / info)
controllers/logger.controller.js → endpoint de prueba
```

El logger complementa al manejo de errores, no lo reemplaza: el `errorHandler` sigue siendo el único que arma la respuesta, y además deja registro de cada error.

---

[← Volver al README](../README.md)
