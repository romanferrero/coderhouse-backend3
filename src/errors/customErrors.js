import AppError from './AppError.js';
import { ERROR_DICTIONARY as ERRORS } from './errorDictionary.js';

// Errores personalizados del dominio de ShipNow. Cada clase representa un caso
// concreto, toma su código y status del diccionario y arma el mensaje y los detalles.

const list = (values) => values.join(', ');

// ---------- Validación de datos de entrada ----------

// Un campo con formato o valor incorrecto (email, precio, stock, edad, etc.).
export class InvalidDataError extends AppError {
  constructor(message, details = null) {
    super(ERRORS.VALIDATION_ERROR, { message, details });
  }
}

export class MissingFieldsError extends AppError {
  constructor(fields) {
    super(ERRORS.MISSING_REQUIRED_FIELDS, {
      message: `Faltan campos obligatorios: ${list(fields)}.`,
      details: { fields },
    });
  }
}

export class BlankFieldsError extends AppError {
  constructor(fields) {
    super(ERRORS.BLANK_REQUIRED_FIELDS, {
      message: `Estos campos no pueden quedar vacíos: ${list(fields)}.`,
      details: { fields },
    });
  }
}

// Un campo de texto llegó como array, objeto o número (ej. { "email": ["ana@mail.com"] }).
export class InvalidFieldTypeError extends AppError {
  constructor(fields) {
    super(ERRORS.INVALID_FIELD_TYPE, {
      message: `Estos campos deben ser texto: ${list(fields)}.`,
      details: { fields, expected: 'string' },
    });
  }
}

export class NoFieldsToUpdateError extends AppError {
  constructor(allowed) {
    super(ERRORS.NO_FIELDS_TO_UPDATE, {
      message: `No se enviaron campos para actualizar. Permitidos: ${list(allowed)}.`,
      details: { allowed },
    });
  }
}

export class InvalidRoleError extends AppError {
  constructor(received, allowed) {
    super(ERRORS.INVALID_ROLE, {
      message: `Rol inválido. Valores permitidos: ${list(allowed)}.`,
      details: { received: received ?? null, allowed },
    });
  }
}

export class InvalidStatusError extends AppError {
  constructor(received, allowed) {
    super(ERRORS.INVALID_STATUS, {
      message: `Estado inválido. Valores permitidos: ${list(allowed)}.`,
      details: { received: received ?? null, allowed },
    });
  }
}

export class InvalidPriorityError extends AppError {
  constructor(received, allowed) {
    super(ERRORS.INVALID_PRIORITY, {
      message: `Prioridad inválida. Valores permitidos: ${list(allowed)}.`,
      details: { received: received ?? null, allowed },
    });
  }
}

// ---------- Usuarios ----------

export class UserNotFoundError extends AppError {
  constructor(id) {
    super(ERRORS.USER_NOT_FOUND, { message: `Usuario con id "${id}" no encontrado.`, details: { id } });
  }
}

export class EmailAlreadyRegisteredError extends AppError {
  constructor(email) {
    super(ERRORS.USER_EMAIL_ALREADY_REGISTERED, {
      message: `El email "${email}" ya está registrado.`,
      details: { email },
    });
  }
}

// Regla de negocio: el sistema nunca puede quedarse sin administradores.
export class LastAdminError extends AppError {
  constructor() {
    super(ERRORS.LAST_ADMIN_REQUIRED);
  }
}

// Regla de negocio: un cliente con pedidos en curso, o un repartidor con envíos en curso, no se elimina.
export class UserDeleteNotAllowedError extends AppError {
  constructor({ id, orders, deliveries }) {
    super(ERRORS.USER_DELETE_NOT_ALLOWED, {
      message: `No se puede eliminar al usuario "${id}": tiene pedidos (${orders}) o envíos (${deliveries}) en curso.`,
      details: { id, orders, deliveries },
    });
  }
}

// ---------- Productos ----------

export class ProductNotFoundError extends AppError {
  constructor(id) {
    super(ERRORS.PRODUCT_NOT_FOUND, { message: `Producto con id "${id}" no encontrado.`, details: { id } });
  }
}

export class ProductCodeAlreadyExistsError extends AppError {
  constructor(code) {
    super(ERRORS.PRODUCT_CODE_ALREADY_EXISTS, {
      message: `Ya existe un producto con el código "${code}".`,
      details: { code },
    });
  }
}

// ---------- Pedidos y entregas ----------

export class OrderNotFoundError extends AppError {
  constructor(id) {
    super(ERRORS.ORDER_NOT_FOUND, { message: `Pedido con id "${id}" no encontrado.`, details: { id } });
  }
}

// El cambio de estado no respeta ORDER_STATUS_TRANSITIONS (ej. PENDING → DELIVERED).
export class OrderStatusTransitionError extends AppError {
  constructor({ from, to, allowed }) {
    super(ERRORS.ORDER_STATUS_TRANSITION_NOT_ALLOWED, {
      message:
        allowed.length > 0
          ? `Un pedido ${from} no puede pasar a ${to}. Estados posibles: ${list(allowed)}.`
          : `Un pedido ${from} ya no puede cambiar de estado.`,
      details: { from, to, allowed },
    });
  }
}

// ASSIGNED, IN_TRANSIT y DELIVERED exigen una entrega con repartidor.
export class OrderCourierRequiredError extends AppError {
  constructor({ id, status }) {
    super(ERRORS.ORDER_COURIER_REQUIRED, {
      message: `El pedido "${id}" no tiene un repartidor asignado: no puede pasar a ${status}.`,
      details: { id, status },
    });
  }
}

export class DeliveryNotFoundError extends AppError {
  constructor(id) {
    super(ERRORS.DELIVERY_NOT_FOUND, { message: `Entrega con id "${id}" no encontrada.`, details: { id } });
  }
}

// La búsqueda por código de seguimiento no encontró ninguna entrega.
export class TrackingNotFoundError extends AppError {
  constructor(trackingCode) {
    super(ERRORS.DELIVERY_NOT_FOUND, {
      message: `No hay ninguna entrega con el código de seguimiento "${trackingCode}".`,
      details: { trackingCode },
    });
  }
}

export class DeliveryAlreadyExistsError extends AppError {
  constructor(orderId) {
    super(ERRORS.DELIVERY_ALREADY_EXISTS, {
      message: `El pedido "${orderId}" ya tiene una entrega.`,
      details: { order: orderId },
    });
  }
}

export class DeliveryOrderNotPendingError extends AppError {
  constructor({ orderId, status }) {
    super(ERRORS.DELIVERY_ORDER_NOT_PENDING, {
      message: `No se puede crear la entrega de un pedido ${status}: tiene que estar PENDING.`,
      details: { order: orderId, status },
    });
  }
}

// El cambio de estado no respeta DELIVERY_STATUS_TRANSITIONS (ej. ASSIGNED → DELIVERED).
export class DeliveryStatusTransitionError extends AppError {
  constructor({ from, to, allowed }) {
    super(ERRORS.DELIVERY_STATUS_TRANSITION_NOT_ALLOWED, {
      message:
        allowed.length > 0
          ? `Una entrega ${from} no puede pasar a ${to}. Estados posibles: ${list(allowed)}.`
          : `Una entrega ${from} ya no puede cambiar de estado.`,
      details: { from, to, allowed },
    });
  }
}

// La entrega terminó, o se quiere cambiar el repartidor de una que ya salió a la calle.
export class DeliveryUpdateNotAllowedError extends AppError {
  constructor({ id, status, fields }) {
    super(ERRORS.DELIVERY_UPDATE_NOT_ALLOWED, {
      message: `Una entrega ${status} no permite modificar: ${list(fields)}.`,
      details: { id, status, fields },
    });
  }
}

export class DeliveryDeleteNotAllowedError extends AppError {
  constructor({ id, status, allowed }) {
    super(ERRORS.DELIVERY_DELETE_NOT_ALLOWED, {
      message: `Una entrega ${status} no se puede eliminar. Estados que lo permiten: ${list(allowed)}.`,
      details: { id, status, allowed },
    });
  }
}

// ---------- Carga de archivos ----------

// La request no trae un archivo en el campo esperado (o no es multipart/form-data).
export class FileRequiredError extends AppError {
  constructor(field) {
    super(ERRORS.FILE_REQUIRED, {
      message: `No se envió ningún archivo. Tiene que llegar como multipart/form-data en el campo "${field}".`,
      details: { field },
    });
  }
}

// El mimetype o la extensión no están entre los permitidos (o no coinciden entre sí).
export class InvalidFileTypeError extends AppError {
  constructor({ fileName, mimeType, allowed }) {
    super(ERRORS.INVALID_FILE_TYPE, {
      message: `El archivo "${fileName}" (${mimeType}) no está permitido. Tipos aceptados: ${list(allowed)}.`,
      details: { fileName, mimeType, allowed },
    });
  }
}

// El nombre y el tipo declarados son válidos, pero los primeros bytes del archivo no corresponden
// a ese tipo (un texto llamado dni.pdf, un PNG renombrado a .jpg, un archivo vacío…).
export class FileContentMismatchError extends AppError {
  constructor({ fileName, mimeType, detected }) {
    super(ERRORS.INVALID_FILE_TYPE, {
      message:
        `El contenido de "${fileName}" no corresponde a un archivo ${mimeType}` +
        (detected ? ` (es un ${detected}).` : '.'),
      details: { fileName, mimeType, detected },
    });
  }
}

export class FileTooLargeError extends AppError {
  constructor({ field, maxSizeBytes }) {
    const maxSizeMB = maxSizeBytes / (1024 * 1024);
    super(ERRORS.FILE_TOO_LARGE, {
      message: `El archivo supera el tamaño máximo de ${maxSizeMB} MB.`,
      details: { field, maxSizeBytes },
    });
  }
}

// El archivo llegó en otro campo, o llegó más de un archivo (cada carga acepta uno solo).
export class UnexpectedFileFieldError extends AppError {
  constructor({ expected, received }) {
    super(ERRORS.UNEXPECTED_FILE_FIELD, {
      message:
        received === expected
          ? `Se envió más de un archivo en el campo "${expected}": se acepta uno solo por carga.`
          : `El archivo tiene que enviarse en el campo "${expected}" (se recibió "${received}").`,
      details: { expected, received },
    });
  }
}

export class InvalidDocumentTypeError extends AppError {
  constructor(received, allowed) {
    super(ERRORS.INVALID_DOCUMENT_TYPE, {
      message: `Tipo de documento inválido. Valores permitidos: ${list(allowed)}.`,
      details: { received: received ?? null, allowed },
    });
  }
}

export class DocumentNotFoundError extends AppError {
  constructor(id) {
    super(ERRORS.DOCUMENT_NOT_FOUND, { message: `Documento con id "${id}" no encontrado.`, details: { id } });
  }
}

// El usuario o la entrega ya tiene la cantidad máxima de archivos (MAX_DOCUMENTS_PER_ENTITY).
export class DocumentLimitReachedError extends AppError {
  constructor({ entity, id, max }) {
    super(ERRORS.DOCUMENT_LIMIT_REACHED, {
      message: `${entity === 'user' ? 'El usuario' : 'La entrega'} "${id}" ya tiene el máximo de ${max} archivos.`,
      details: { entity, id, max },
    });
  }
}

// Los metadatos están en la base pero el archivo ya no está en el servidor (se borró a mano).
export class DocumentFileMissingError extends AppError {
  constructor(id) {
    super(ERRORS.DOCUMENT_NOT_FOUND, {
      message: `El archivo del documento "${id}" ya no está disponible en el servidor.`,
      details: { id },
    });
  }
}

// Falla del disco al escribir el archivo o de MongoDB al registrar sus metadatos.
export class FileUploadFailedError extends AppError {
  constructor(cause) {
    super(ERRORS.FILE_UPLOAD_FAILED, { cause });
  }
}

// ---------- Módulo de mocks ----------

// La cantidad no es un número entero ("abc", "2.5", un valor repetido, etc.).
export class InvalidMockQuantityError extends AppError {
  constructor({ param, received, min, max }) {
    super(ERRORS.MOCK_INVALID_QUANTITY, {
      message: `"${param}" debe ser un número entero entre ${min} y ${max}.`,
      details: { param, received, min, max },
    });
  }
}

export class NegativeMockQuantityError extends AppError {
  constructor({ param, received, min, max }) {
    super(ERRORS.MOCK_NEGATIVE_QUANTITY, {
      message: `"${param}" no puede ser negativo. Debe ser un entero entre ${min} y ${max}.`,
      details: { param, received, min, max },
    });
  }
}

// La cantidad es un entero, pero es 0 o supera el máximo permitido por request.
export class MockQuantityOutOfRangeError extends AppError {
  constructor({ param, received, min, max }) {
    super(ERRORS.MOCK_QUANTITY_OUT_OF_RANGE, {
      message: `"${param}" debe estar entre ${min} y ${max}.`,
      details: { param, received, min, max },
    });
  }
}

export class MockSeedForbiddenError extends AppError {
  constructor() {
    super(ERRORS.MOCK_SEED_FORBIDDEN);
  }
}

// Se pidió cargar pedidos sin tener antes clientes y repartidores de prueba.
export class MockSeedRequirementsError extends AppError {
  constructor(message, details = null) {
    super(ERRORS.MOCK_SEED_REQUIREMENTS_NOT_MET, { message, details });
  }
}

export class MockGenerationError extends AppError {
  constructor(cause) {
    super(ERRORS.MOCK_GENERATION_FAILED, { cause });
  }
}

// Falla de MongoDB durante la inserción. `rolledBack` indica si se pudo deshacer lo ya insertado.
export class MockSeedFailedError extends AppError {
  constructor({ collection, rolledBack, cause }) {
    super(ERRORS.MOCK_SEED_FAILED, {
      message: `No se pudieron cargar los datos de prueba en la colección "${collection}".`,
      details: { collection, rolledBack },
      cause,
    });
  }
}

export class MockClearFailedError extends AppError {
  constructor(cause) {
    super(ERRORS.MOCK_CLEAR_FAILED, { cause });
  }
}

// ---------- Errores de la request ----------

export class RouteNotFoundError extends AppError {
  constructor(method, path) {
    super(ERRORS.ROUTE_NOT_FOUND, {
      message: `Ruta no encontrada: ${method} ${path}`,
      details: { method, path },
    });
  }
}
