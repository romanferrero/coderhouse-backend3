import { fakerES as faker } from '@faker-js/faker';
import {
  CODES,
  DELIVERY_STATUS,
  DELIVERY_STATUS_BY_ORDER_STATUS,
  DELIVERY_STATUSES_WITH_COURIER,
  MAX_DELIVERY_DAYS_BY_PRIORITY,
} from '../constants/index.js';

// Genera la entrega de un pedido con la misma forma que DeliveryModel:
// - el estado se deriva del estado del pedido (no se elige al azar),
// - solo lleva repartidor si el estado lo requiere,
// - todas las fechas son posteriores a la creación del pedido: se crea junto con él,
//   la fecha estimada depende de la prioridad y la de entrega cae entre el pedido y hoy.
export const generateDelivery = ({ order, courierIds }) => {
  const status = DELIVERY_STATUS_BY_ORDER_STATUS[order.status];
  const needsCourier = DELIVERY_STATUSES_WITH_COURIER.includes(status);

  if (needsCourier && courierIds.length === 0) {
    throw new Error(`No hay repartidores para asignar a la entrega del pedido ${order.code}.`);
  }

  return {
    _id: faker.database.mongodbObjectId(),
    order: order._id,
    courier: needsCourier ? faker.helpers.arrayElement(courierIds) : null,
    trackingCode: `${CODES.TRACKING.PREFIX}-${faker.string.alphanumeric({ length: CODES.TRACKING.LENGTH, casing: 'upper' })}`,
    status,
    estimatedAt: faker.date.soon({ days: MAX_DELIVERY_DAYS_BY_PRIORITY[order.priority], refDate: order.createdAt }),
    deliveredAt:
      status === DELIVERY_STATUS.DELIVERED ? faker.date.between({ from: order.createdAt, to: new Date() }) : null,
    createdAt: order.createdAt,
  };
};

export const generateDeliveries = (orders, { courierIds }) =>
  orders.map((order) => generateDelivery({ order, courierIds }));
