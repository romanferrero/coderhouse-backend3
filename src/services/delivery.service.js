import deliveryRepository from '../repositories/delivery.repository.js';
import userRepository from '../repositories/user.repository.js';
import documentService from './document.service.js';
import orderService from './order.service.js';
import logger from '../logger/index.js';
import {
  CODES,
  DEFAULT_DELIVERY_PROOF_TYPE,
  DELIVERY_PROOF_TYPES,
  DELIVERY_STATUS,
  DELIVERY_STATUS_TRANSITIONS,
  DELIVERY_STATUSES_ASSIGNABLE,
  DELIVERY_STATUSES_DELETABLE,
  DELIVERY_STATUSES_FINAL,
  MAX_DELIVERY_DAYS_BY_PRIORITY,
  MAX_DOCUMENTS_PER_ENTITY,
  ORDER_STATUS,
  ORDER_STATUS_BY_DELIVERY_STATUS,
  USER_ROLES,
} from '../constants/index.js';
import {
  BlankFieldsError,
  DeliveryAlreadyExistsError,
  DeliveryDeleteNotAllowedError,
  DeliveryNotFoundError,
  DeliveryOrderNotPendingError,
  DeliveryStatusTransitionError,
  DeliveryUpdateNotAllowedError,
  InvalidDataError,
  InvalidFieldTypeError,
  InvalidStatusError,
  MissingFieldsError,
  NoFieldsToUpdateError,
  OrderNotFoundError,
  TrackingNotFoundError,
  UserNotFoundError,
} from '../errors/index.js';
import { generateCode } from '../utils/code.js';
import { pick } from '../utils/pick.js';
import { findBlankFields, findBlankProvidedFields, findNonStringFields } from '../utils/validation.js';
import { normalizePagination, buildPaginatedResult } from '../utils/pagination.js';

const VALID_STATUSES = Object.values(DELIVERY_STATUS);
const VALID_PROOF_TYPES = Object.values(DELIVERY_PROOF_TYPES);

const CREATE_FIELDS = ['order', 'courier', 'estimatedAt'];
const UPDATE_FIELDS = ['courier', 'estimatedAt'];
const REQUIRED_FIELDS = ['order'];
const DAY_MS = 24 * 60 * 60 * 1000;

class DeliveryService {
  constructor({ repository, userRepository, orders, documents }) {
    this.repository = repository;
    this.userRepository = userRepository;
    this.orders = orders;
    this.documents = documents;
  }

  // ---------- Validaciones ----------

  normalizeStatus(status) {
    const normalized = typeof status === 'string' ? status.toUpperCase() : null;
    if (!VALID_STATUSES.includes(normalized)) throw new InvalidStatusError(status, VALID_STATUSES);
    return normalized;
  }

  parseEstimatedAt(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      throw new InvalidDataError('La fecha estimada debe ser una fecha válida (ISO 8601).', { field: 'estimatedAt' });
    }
    if (date <= new Date()) {
      throw new InvalidDataError('La fecha estimada debe ser posterior a la actual.', { field: 'estimatedAt' });
    }
    return date;
  }

  // Regla de negocio: solo un usuario con rol COURIER puede llevar una entrega.
  async findCourier(id) {
    const courier = await this.userRepository.findById(id);
    if (!courier) throw new UserNotFoundError(id);
    if (courier.role !== USER_ROLES.COURIER) {
      throw new InvalidDataError(`El repartidor de la entrega debe tener rol ${USER_ROLES.COURIER}.`, {
        field: 'courier',
        role: courier.role,
      });
    }
    return courier;
  }

  // ---------- Consultas ----------

  async getDeliveries({ page, limit, status } = {}) {
    const filter = {};
    if (status) filter.status = this.normalizeStatus(status);

    const pagination = normalizePagination({ page, limit });
    const { docs, total } = await this.repository.findAll({ filter, ...pagination });
    return buildPaginatedResult({ docs, total, ...pagination });
  }

  async getDeliveryById(id) {
    const delivery = await this.repository.findById(id);
    if (!delivery) throw new DeliveryNotFoundError(id);
    return delivery;
  }

  // Seguimiento público: acepta el código en minúsculas y solo devuelve el estado y las fechas.
  async track(trackingCode) {
    const code = trackingCode.trim().toUpperCase();
    const delivery = await this.repository.findByTrackingCode(code);
    if (!delivery) throw new TrackingNotFoundError(code);

    const { order, ...data } = delivery;
    return { ...data, orderCode: order?.code ?? null };
  }

  // ---------- Alta, edición, cambio de estado y baja ----------

  // La entrega se crea para un pedido PENDING que todavía no tenga una. Si se indica el repartidor, queda
  // asignada (y el pedido también); si no, espera en WAITING_COURIER. El código de seguimiento lo genera
  // la API y la fecha estimada, si no se envía, sale de la prioridad del pedido.
  async createDelivery(payload) {
    const data = pick(payload, CREATE_FIELDS);

    const missing = findBlankFields(data, REQUIRED_FIELDS);
    if (missing.length > 0) throw new MissingFieldsError(missing);
    this.validateProvided(data);

    const estimatedAt = data.estimatedAt ? this.parseEstimatedAt(data.estimatedAt) : null;
    const order = await this.orders.getOrderById(data.order);
    if (data.courier) await this.findCourier(data.courier);
    if (await this.repository.findByOrder(order._id)) throw new DeliveryAlreadyExistsError(data.order);
    if (order.status !== ORDER_STATUS.PENDING) {
      throw new DeliveryOrderNotPendingError({ orderId: data.order, status: order.status });
    }

    const delivery = await this.repository.create({
      order: order._id,
      trackingCode: generateCode(CODES.TRACKING.PREFIX, CODES.TRACKING.LENGTH),
      status: DELIVERY_STATUS.WAITING_COURIER,
      estimatedAt: estimatedAt ?? new Date(Date.now() + MAX_DELIVERY_DAYS_BY_PRIORITY[order.priority] * DAY_MS),
    });

    if (data.courier) {
      try {
        await this.assignCourier(delivery, data.courier);
      } catch (error) {
        // Sin el repartidor el alta quedaría a medias: se deshace.
        await this.repository.deleteById(delivery._id);
        throw error;
      }
    }
    logger.info(`Entrega creada: ${delivery._id} (${delivery.trackingCode}) para el pedido ${order.code}`);
    return this.getDeliveryById(delivery._id);
  }

  // Los campos que se enviaron no pueden estar vacíos y tienen que ser texto.
  validateProvided(data) {
    const fields = Object.keys(data);
    const blank = findBlankProvidedFields(data, fields);
    if (blank.length > 0) throw new BlankFieldsError(blank);
    const invalid = findNonStringFields(data, fields);
    if (invalid.length > 0) throw new InvalidFieldTypeError(invalid);
  }

  // Cambia el repartidor y/o la fecha estimada. Asignar el primer repartidor pasa la entrega (y el pedido)
  // a ASSIGNED. El repartidor no se cambia si la entrega ya salió, y una entrega terminada no se modifica.
  async updateDelivery(id, payload) {
    const data = pick(payload, UPDATE_FIELDS);
    if (Object.keys(data).length === 0) throw new NoFieldsToUpdateError(UPDATE_FIELDS);
    this.validateProvided(data);
    const estimatedAt = data.estimatedAt ? this.parseEstimatedAt(data.estimatedAt) : null;

    const delivery = await this.getDeliveryById(id);
    const { status } = delivery;
    const blocked = DELIVERY_STATUSES_FINAL.includes(status)
      ? Object.keys(data)
      : Object.keys(data).filter((field) => field === 'courier' && !DELIVERY_STATUSES_ASSIGNABLE.includes(status));
    if (blocked.length > 0) throw new DeliveryUpdateNotAllowedError({ id, status, fields: blocked });

    if (data.courier) {
      await this.findCourier(data.courier);
      await this.assignCourier(delivery, data.courier);
    }
    if (estimatedAt) await this.repository.updateById(id, { estimatedAt });
    logger.info(`Entrega ${id} actualizada: ${Object.keys(data).join(', ')}`);
    return this.getDeliveryById(id);
  }

  async assignCourier(delivery, courierId) {
    const previous = delivery.courier?._id ?? null;
    await this.repository.updateById(delivery._id, { courier: courierId });
    if (delivery.status === DELIVERY_STATUS.ASSIGNED) return;
    try {
      await this.orders.changeOrderStatus(delivery.order?._id, ORDER_STATUS.ASSIGNED);
    } catch (error) {
      await this.repository.updateById(delivery._id, { courier: previous });
      throw error;
    }
  }

  // El estado de la entrega y el de su pedido avanzan juntos: el cambio lo hace OrderService, que es el
  // único que sabe actualizar los dos. Si ya tiene ese estado, se devuelve sin cambios.
  async changeStatus(id, status) {
    const nextStatus = this.normalizeStatus(status);
    const delivery = await this.getDeliveryById(id);
    if (delivery.status === nextStatus) return delivery;

    const allowed = DELIVERY_STATUS_TRANSITIONS[delivery.status];
    if (!allowed.includes(nextStatus)) {
      throw new DeliveryStatusTransitionError({ from: delivery.status, to: nextStatus, allowed });
    }
    if (!delivery.order) throw new OrderNotFoundError(null);

    await this.orders.changeOrderStatus(delivery.order._id, ORDER_STATUS_BY_DELIVERY_STATUS[nextStatus]);
    logger.info(`Estado de la entrega ${id} cambiado de ${delivery.status} a ${nextStatus}`);
    return this.getDeliveryById(id);
  }

  async deleteDelivery(id) {
    const { status } = await this.getDeliveryById(id);
    if (!DELIVERY_STATUSES_DELETABLE.includes(status)) {
      throw new DeliveryDeleteNotAllowedError({ id, status, allowed: DELIVERY_STATUSES_DELETABLE });
    }
    const deleted = await this.repository.deleteById(id);
    if (!deleted) throw new DeliveryNotFoundError(id);
    logger.info(`Entrega eliminada: ${id}`);
    // Sin la entrega, sus comprobantes quedarían en uploads/ sin entidad.
    await this.documents.removeFiles(deleted.proofs);
  }

  // ---------- Comprobantes ----------

  // Igual que los documentos de usuario, pero el tipo es opcional (DELIVERY_PHOTO por defecto).
  // Si algo falla, el archivo se borra.
  async addProof(id, { file, documentType }) {
    try {
      const type = this.documents.parseDocumentType(documentType, VALID_PROOF_TYPES, {
        defaultType: DEFAULT_DELIVERY_PROOF_TYPE,
      });
      await this.getDeliveryById(id);

      const metadata = this.documents.buildMetadata(file, type);
      const delivery = await this.documents.persist(() =>
        this.repository.addProof(id, metadata, { max: MAX_DOCUMENTS_PER_ENTITY })
      );
      if (!delivery) {
        await this.getDeliveryById(id); // 404 si se borró mientras tanto
        throw this.documents.limitReached({ entity: 'delivery', id });
      }

      logger.info(`Comprobante ${type} asociado a la entrega ${id}: ${this.documents.describe(metadata)}`);
      return delivery;
    } catch (error) {
      await this.documents.discard(file);
      throw error;
    }
  }

  async getProofs(id) {
    const delivery = await this.getDeliveryById(id);
    return delivery.proofs ?? [];
  }

  async getProofFile(id, proofId) {
    const delivery = await this.getDeliveryById(id);
    return this.documents.getFile(delivery.proofs, proofId);
  }
}

export default new DeliveryService({
  repository: deliveryRepository,
  userRepository,
  orders: orderService,
  documents: documentService,
});
