import { isValidObjectId } from 'mongoose';
import { DeliveryModel } from '../models/delivery.model.js';

const ORDER_PROJECTION = 'code status priority total customer';
const COURIER_PROJECTION = 'first_name last_name email role';

// En el listado no van los comprobantes: crecen con cada carga y se consultan por entrega
// (GET /api/deliveries/:did/proofs).
const LIST_PROJECTION = '-proofs';
const TRACKING_PROJECTION = 'trackingCode status estimatedAt deliveredAt updatedAt order -_id';

const populateRelations = (query) =>
  query.populate('order', ORDER_PROJECTION).populate('courier', COURIER_PROJECTION);

class DeliveryRepository {
  async findAll({ filter = {}, page = 1, limit = 10, sort = { createdAt: -1 } } = {}) {
    const [docs, total] = await Promise.all([
      populateRelations(DeliveryModel.find(filter, LIST_PROJECTION))
        .sort(sort)
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      DeliveryModel.countDocuments(filter),
    ]);
    return { docs, total };
  }

  async findById(id) {
    if (!isValidObjectId(id)) return null;
    return populateRelations(DeliveryModel.findById(id)).lean();
  }

  // Consulta pública por código de seguimiento: sin ids, datos del cliente, del repartidor ni comprobantes.
  async findByTrackingCode(trackingCode) {
    return DeliveryModel.findOne({ trackingCode }, TRACKING_PROJECTION).populate('order', 'code -_id').lean();
  }

  // Envíos de un repartidor que no están en ninguno de los estados indicados.
  async countByCourier(courierId, { excludeStatuses = [] } = {}) {
    return DeliveryModel.countDocuments({ courier: courierId, status: { $nin: excludeStatuses } });
  }

  async create(data) {
    const created = await DeliveryModel.create(data);
    return this.findById(created._id);
  }

  async deleteById(id) {
    if (!isValidObjectId(id)) return null;
    return DeliveryModel.findByIdAndDelete(id).lean();
  }

  // Cada pedido tiene como máximo una entrega.
  async findByOrder(orderId) {
    return DeliveryModel.findOne({ order: orderId }).lean();
  }

  async updateById(id, data) {
    return DeliveryModel.findByIdAndUpdate(id, data, { returnDocument: 'after', runValidators: true }).lean();
  }

  // Agrega los metadatos de un comprobante. Devuelve la entrega actualizada, con pedido y repartidor, o
  // null si no existe o ya tiene `max` comprobantes. El tope va en el filtro para que sea atómico: dos
  // cargas simultáneas no lo pueden superar.
  async addProof(id, proof, { max }) {
    if (!isValidObjectId(id)) return null;
    return populateRelations(
      DeliveryModel.findOneAndUpdate(
        { _id: id, [`proofs.${max - 1}`]: { $exists: false } },
        { $push: { proofs: proof } },
        { returnDocument: 'after', runValidators: true }
      )
    ).lean();
  }

  async createMany(deliveries) {
    const created = await DeliveryModel.insertMany(deliveries);
    return created.length;
  }

  // Metadatos de los comprobantes de las entregas que borraría deleteByOrdersOrCouriers.
  async findProofsByOrdersOrCouriers({ orderIds = [], courierIds = [] }) {
    const deliveries = await DeliveryModel.find(
      { $or: [{ order: { $in: orderIds } }, { courier: { $in: courierIds } }] },
      'proofs'
    ).lean();
    return deliveries.flatMap((delivery) => delivery.proofs ?? []);
  }

  async deleteByOrdersOrCouriers({ orderIds = [], courierIds = [] }) {
    const { deletedCount } = await DeliveryModel.deleteMany({
      $or: [{ order: { $in: orderIds } }, { courier: { $in: courierIds } }],
    });
    return deletedCount;
  }
}

export default new DeliveryRepository();
