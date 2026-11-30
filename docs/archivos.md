# Carga de archivos

La API recibe **documentos de usuario** y **comprobantes de entrega** como `multipart/form-data` con **[Multer](https://github.com/expressjs/multer)**. Cada archivo se guarda en una carpeta del servidor y queda asociado a su entidad: en MongoDB se registran solo sus **metadatos**, nunca el archivo.

## Endpoints de carga

| Método | Ruta | Campos del form | Respuesta |
| ------ | ---- | --------------- | --------- |
| POST   | `/api/users/:uid/documents` | `document` (archivo) y `documentType`, los dos obligatorios | `201` con el usuario y todos sus `documents` |
| GET    | `/api/users/:uid/documents` | — | Metadatos de los documentos del usuario |
| GET    | `/api/users/:uid/documents/:docId/file` | — | El archivo, con su nombre original |
| POST   | `/api/deliveries/:did/proofs` | `proof` (archivo, obligatorio) y `documentType` (opcional) | `201` con la entrega y todos sus `proofs` |
| GET    | `/api/deliveries/:did/proofs` | — | Metadatos de los comprobantes de la entrega |
| GET    | `/api/deliveries/:did/proofs/:proofId/file` | — | El archivo, con su nombre original |

`GET /api/users/:uid` y `GET /api/deliveries/:did` también devuelven los `documents` y `proofs` de la entidad. Los listados (`GET /api/users`, `GET /api/deliveries`) no los incluyen, para que cada página pese poco.

## Qué tipos y tamaños aceptan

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

## Configuración de Multer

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

## Estructura de carpetas

```
uploads/              # ignorada por Git: los archivos subidos nunca van al repositorio
├── users/            # documentos de usuario (DNI, licencias de conducir, comprobantes de domicilio)
├── deliveries/       # comprobantes de entrega (fotos, remitos firmados)
└── test/             # solo con NODE_ENV=test (users/ y deliveries/); npm test la vacía al empezar y al terminar
```

`uploads/` está en `.gitignore` y en `.dockerignore`, y se crea sola con la primera carga. En Docker conviene montarla como volumen (ver [Uploads en el contenedor](produccion-y-docker.md#uploads-en-el-contenedor)).

## Qué se guarda en MongoDB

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

## Ningún archivo queda suelto

- Si el tipo o el tamaño no son válidos, el archivo no se guarda (Multer borra lo que había empezado a escribir).
- Si el archivo se guardó pero después falla algo (tipo de documento inválido, la entidad no existe, MongoDB no responde), el service lo borra antes de responder el error.
- Al eliminar un usuario (`DELETE /api/users/:uid`) o los datos de prueba (`DELETE /api/mocks/seed`), también se borran sus archivos.

## Cómo se reparte por capas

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

## Validaciones y errores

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

## Logging de las cargas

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

## Cómo probar la carga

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

---

[← Volver al README](../README.md)
