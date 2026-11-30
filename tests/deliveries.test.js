import { expect } from 'chai';
import { api } from './helpers/api.js';
import { clearDatabase } from './helpers/db.js';
import { expectSuccess, expectError, expectPaginated } from './helpers/assertions.js';
import { NON_EXISTENT_ID, createCustomer, createCourier, createOrder, createDelivery } from './helpers/fixtures.js';

const ALL_STATUSES = ['WAITING_COURIER', 'ASSIGNED', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED'];

describe('Entregas — /api/deliveries', () => {
  let customer;
  let courier;

  beforeEach(async () => {
    await clearDatabase();
    customer = await createCustomer();
    courier = await createCourier();
  });

  after(clearDatabase);

  describe('GET /api/deliveries', () => {
    it('lista las entregas con el pedido y el repartidor populados', async () => {
      const order = await createOrder({ customer, status: 'IN_TRANSIT' });
      await createDelivery({ order, courier });

      const payload = expectSuccess(await api.get('/api/deliveries'), 200);

      expectPaginated(payload, { total: 1 });
      const [delivery] = payload.docs;
      expect(delivery).to.include.all.keys('_id', 'order', 'courier', 'trackingCode', 'status', 'estimatedAt');
      expect(delivery.status).to.equal('IN_TRANSIT');
      expect(delivery.trackingCode).to.match(/^TRK-[A-Z0-9]{10}$/);
      expect(delivery.order).to.include({ _id: order._id, code: order.code, status: 'IN_TRANSIT' });
      expect(delivery.courier).to.include({ _id: courier._id, email: courier.email, role: 'COURIER' });
      expect(delivery.courier).to.not.have.property('password');
      // Los comprobantes no viajan en el listado: se consultan con GET /api/deliveries/:did/proofs.
      expect(delivery).to.not.have.property('proofs');
    });

    it('filtra por estado (acepta minúsculas)', async () => {
      await createDelivery({ order: await createOrder({ customer, status: 'PENDING' }) });
      await createDelivery({ order: await createOrder({ customer, status: 'DELIVERED' }), courier });

      const payload = expectSuccess(await api.get('/api/deliveries').query({ status: 'waiting_courier' }), 200);

      expectPaginated(payload, { total: 1 });
      expect(payload.docs[0].status).to.equal('WAITING_COURIER');
      expect(payload.docs[0].courier).to.equal(null);
    });

    it('400 INVALID_STATUS con un estado inexistente', async () => {
      const body = expectError(await api.get('/api/deliveries').query({ status: 'perdida' }), 400, 'INVALID_STATUS');

      expect(body.details).to.deep.equal({ received: 'perdida', allowed: ALL_STATUSES });
    });
  });

  describe('GET /api/deliveries/:did', () => {
    it('devuelve la entrega', async () => {
      const order = await createOrder({ customer, status: 'ASSIGNED' });
      const delivery = await createDelivery({ order, courier });

      const payload = expectSuccess(await api.get(`/api/deliveries/${delivery._id}`), 200);

      expect(payload).to.include({ _id: delivery._id, trackingCode: delivery.trackingCode, status: 'ASSIGNED' });
      expect(payload.order._id).to.equal(order._id);
      expect(payload.courier._id).to.equal(courier._id);
    });

    it('404 DELIVERY_NOT_FOUND si la entrega no existe', async () => {
      const body = expectError(await api.get(`/api/deliveries/${NON_EXISTENT_ID}`), 404, 'DELIVERY_NOT_FOUND');

      expect(body.details).to.deep.equal({ id: NON_EXISTENT_ID });
    });
  });

  const DAY_MS = 24 * 60 * 60 * 1000;
  const inDays = (days) => new Date(Date.now() + days * DAY_MS).toISOString();
  const getOrder = async (id) => expectSuccess(await api.get(`/api/orders/${id}`), 200);
  const getDelivery = async (id) => expectSuccess(await api.get(`/api/deliveries/${id}`), 200);
  const postDelivery = (body) => api.post('/api/deliveries').send(body);

  describe('POST /api/deliveries', () => {
    let order;

    beforeEach(async () => {
      order = await createOrder({ customer, priority: 'HIGH' });
    });

    it('crea la entrega en WAITING_COURIER, con código de seguimiento y fecha según la prioridad', async () => {
      const payload = expectSuccess(await postDelivery({ order: order._id }), 201);

      expect(payload).to.include({ status: 'WAITING_COURIER', courier: null, deliveredAt: null });
      expect(payload.trackingCode).to.match(/^TRK-[A-Z0-9]{10}$/);
      expect(payload.order).to.include({ _id: order._id, status: 'PENDING' });
      expect(payload.proofs).to.deep.equal([]);
      // HIGH: 2 días.
      expect(new Date(payload.estimatedAt).getTime()).to.be.closeTo(Date.now() + 2 * DAY_MS, 10_000);
      expect((await getDelivery(payload._id)).trackingCode).to.equal(payload.trackingCode);
    });

    it('con repartidor queda ASSIGNED y el pedido también; ignora status y trackingCode', async () => {
      const estimatedAt = inDays(3);
      const payload = expectSuccess(
        await postDelivery({ order: order._id, courier: courier._id, estimatedAt, status: 'DELIVERED', trackingCode: 'X' }),
        201
      );

      expect(payload).to.include({ status: 'ASSIGNED', estimatedAt });
      expect(payload.trackingCode).to.match(/^TRK-/);
      expect(payload.courier._id).to.equal(courier._id);
      expect((await getOrder(order._id)).status).to.equal('ASSIGNED');
    });

    it('400 MISSING_REQUIRED_FIELDS sin pedido', async () => {
      const body = expectError(await postDelivery({ courier: courier._id }), 400, 'MISSING_REQUIRED_FIELDS');

      expect(body.details).to.deep.equal({ fields: ['order'] });
    });

    it('400 INVALID_FIELD_TYPE si el pedido llega como objeto', async () => {
      const body = expectError(await postDelivery({ order: { $ne: null } }), 400, 'INVALID_FIELD_TYPE');

      expect(body.details.fields).to.deep.equal(['order']);
    });

    ['no-es-fecha', '2020-01-01T00:00:00.000Z'].forEach((estimatedAt) => {
      it(`400 VALIDATION_ERROR con estimatedAt ${estimatedAt}`, async () => {
        const body = expectError(await postDelivery({ order: order._id, estimatedAt }), 400, 'VALIDATION_ERROR');

        expect(body.details).to.deep.equal({ field: 'estimatedAt' });
      });
    });

    it('400 VALIDATION_ERROR si el repartidor no tiene rol COURIER y no crea nada', async () => {
      const body = expectError(
        await postDelivery({ order: order._id, courier: customer._id }),
        400,
        'VALIDATION_ERROR'
      );

      expect(body.details).to.deep.equal({ field: 'courier', role: 'USER' });
      expectPaginated(expectSuccess(await api.get('/api/deliveries'), 200), { total: 0 });
      expect((await getOrder(order._id)).status).to.equal('PENDING');
    });

    it('404 ORDER_NOT_FOUND si el pedido no existe', async () => {
      expectError(await postDelivery({ order: NON_EXISTENT_ID }), 404, 'ORDER_NOT_FOUND');
    });

    it('404 USER_NOT_FOUND si el repartidor no existe', async () => {
      expectError(await postDelivery({ order: order._id, courier: NON_EXISTENT_ID }), 404, 'USER_NOT_FOUND');
    });

    it('409 DELIVERY_ALREADY_EXISTS si el pedido ya tiene entrega', async () => {
      await createDelivery({ order });

      const body = expectError(await postDelivery({ order: order._id }), 409, 'DELIVERY_ALREADY_EXISTS');

      expect(body.details).to.deep.equal({ order: order._id });
    });

    it('409 DELIVERY_ORDER_NOT_PENDING si el pedido está cancelado', async () => {
      const cancelled = await createOrder({ customer, status: 'CANCELLED' });

      const body = expectError(await postDelivery({ order: cancelled._id }), 409, 'DELIVERY_ORDER_NOT_PENDING');

      expect(body.details).to.deep.equal({ order: cancelled._id, status: 'CANCELLED' });
    });
  });

  describe('GET /api/deliveries/tracking/:trackingCode', () => {
    it('devuelve el estado sin ids ni datos personales (acepta minúsculas)', async () => {
      const order = await createOrder({ customer, status: 'IN_TRANSIT' });
      const delivery = await createDelivery({ order, courier });

      const res = await api.get(`/api/deliveries/tracking/${delivery.trackingCode.toLowerCase()}`);
      const payload = expectSuccess(res, 200);

      expect(payload).to.have.all.keys('trackingCode', 'orderCode', 'status', 'estimatedAt', 'deliveredAt', 'updatedAt');
      expect(payload).to.include({
        trackingCode: delivery.trackingCode,
        orderCode: order.code,
        status: 'IN_TRANSIT',
        estimatedAt: delivery.estimatedAt,
        deliveredAt: null,
      });
      [customer.email, courier.email, customer._id, courier._id, order._id, delivery._id].forEach((privateData) =>
        expect(res.text).to.not.include(privateData)
      );
    });

    it('404 DELIVERY_NOT_FOUND si ningún envío tiene ese código', async () => {
      const body = expectError(await api.get('/api/deliveries/tracking/TRK-0000000000'), 404, 'DELIVERY_NOT_FOUND');

      expect(body.details).to.deep.equal({ trackingCode: 'TRK-0000000000' });
    });
  });

  describe('PUT /api/deliveries/:did', () => {
    const put = (id, body) => api.put(`/api/deliveries/${id}`).send(body);

    it('asignar el primer repartidor pasa la entrega y el pedido a ASSIGNED', async () => {
      const order = await createOrder({ customer });
      const delivery = await createDelivery({ order });

      const payload = expectSuccess(await put(delivery._id, { courier: courier._id }), 200);

      expect(payload.status).to.equal('ASSIGNED');
      expect(payload.courier._id).to.equal(courier._id);
      expect((await getOrder(order._id)).status).to.equal('ASSIGNED');
    });

    it('cambia el repartidor y la fecha estimada de una entrega ASSIGNED', async () => {
      const order = await createOrder({ customer, status: 'ASSIGNED' });
      const delivery = await createDelivery({ order, courier });
      const other = await createCourier();
      const estimatedAt = inDays(4);

      const payload = expectSuccess(await put(delivery._id, { courier: other._id, estimatedAt }), 200);

      expect(payload).to.include({ status: 'ASSIGNED', estimatedAt });
      expect(payload.courier._id).to.equal(other._id);
    });

    it('en IN_TRANSIT se puede cambiar la fecha estimada', async () => {
      const delivery = await createDelivery({ order: await createOrder({ customer, status: 'IN_TRANSIT' }), courier });
      const estimatedAt = inDays(1);

      expect(expectSuccess(await put(delivery._id, { estimatedAt }), 200).estimatedAt).to.equal(estimatedAt);
    });

    it('400 NO_FIELDS_TO_UPDATE sin campos editables', async () => {
      const delivery = await createDelivery({ order: await createOrder({ customer }) });

      const body = expectError(await put(delivery._id, { status: 'DELIVERED' }), 400, 'NO_FIELDS_TO_UPDATE');

      expect(body.details).to.deep.equal({ allowed: ['courier', 'estimatedAt'] });
    });

    it('400 BLANK_REQUIRED_FIELDS si el repartidor llega vacío o null', async () => {
      const delivery = await createDelivery({ order: await createOrder({ customer }) });

      for (const value of ['', null]) {
        const body = expectError(await put(delivery._id, { courier: value }), 400, 'BLANK_REQUIRED_FIELDS');
        expect(body.details).to.deep.equal({ fields: ['courier'] });
      }
    });

    it('404 DELIVERY_NOT_FOUND si la entrega no existe', async () => {
      expectError(await put(NON_EXISTENT_ID, { courier: courier._id }), 404, 'DELIVERY_NOT_FOUND');
    });

    it('409 DELIVERY_UPDATE_NOT_ALLOWED al cambiar el repartidor en IN_TRANSIT, sin tocar la fecha', async () => {
      const delivery = await createDelivery({ order: await createOrder({ customer, status: 'IN_TRANSIT' }), courier });
      const other = await createCourier();

      const body = expectError(
        await put(delivery._id, { courier: other._id, estimatedAt: inDays(2) }),
        409,
        'DELIVERY_UPDATE_NOT_ALLOWED'
      );

      expect(body.details).to.deep.equal({ id: delivery._id, status: 'IN_TRANSIT', fields: ['courier'] });
      const found = await getDelivery(delivery._id);
      expect(found.courier._id).to.equal(courier._id);
      expect(found.estimatedAt).to.equal(delivery.estimatedAt);
    });

    it('409 DELIVERY_UPDATE_NOT_ALLOWED si la entrega ya terminó', async () => {
      const delivery = await createDelivery({ order: await createOrder({ customer, status: 'DELIVERED' }), courier });

      const body = expectError(await put(delivery._id, { estimatedAt: inDays(2) }), 409, 'DELIVERY_UPDATE_NOT_ALLOWED');

      expect(body.details.fields).to.deep.equal(['estimatedAt']);
    });
  });

  describe('PATCH /api/deliveries/:did/status', () => {
    const patch = (id, status) => api.patch(`/api/deliveries/${id}/status`).send({ status });

    it('avanza la entrega y su pedido juntos (acepta minúsculas) y completa deliveredAt', async () => {
      const order = await createOrder({ customer, status: 'IN_TRANSIT' });
      const delivery = await createDelivery({ order, courier });

      const payload = expectSuccess(await patch(delivery._id, 'delivered'), 200);

      expect(payload.status).to.equal('DELIVERED');
      expect(new Date(payload.deliveredAt).getTime()).to.be.closeTo(Date.now(), 10_000);
      expect((await getOrder(order._id)).status).to.equal('DELIVERED');
    });

    it('cancelar la entrega cancela el pedido', async () => {
      const order = await createOrder({ customer });
      const delivery = await createDelivery({ order });

      expect(expectSuccess(await patch(delivery._id, 'CANCELLED'), 200).status).to.equal('CANCELLED');
      expect((await getOrder(order._id)).status).to.equal('CANCELLED');
    });

    it('si ya tiene ese estado la devuelve sin cambios', async () => {
      const delivery = await createDelivery({ order: await createOrder({ customer }) });

      const payload = expectSuccess(await patch(delivery._id, 'WAITING_COURIER'), 200);

      expect(payload.updatedAt).to.equal(delivery.updatedAt);
    });

    it('400 INVALID_STATUS con un estado inexistente o ausente', async () => {
      const delivery = await createDelivery({ order: await createOrder({ customer }) });

      const body = expectError(await patch(delivery._id, 'PENDING'), 400, 'INVALID_STATUS');
      expect(body.details).to.deep.equal({ received: 'PENDING', allowed: ALL_STATUSES });
      expectError(await patch(delivery._id, undefined), 400, 'INVALID_STATUS');
    });

    it('404 DELIVERY_NOT_FOUND si la entrega no existe', async () => {
      expectError(await patch(NON_EXISTENT_ID, 'CANCELLED'), 404, 'DELIVERY_NOT_FOUND');
    });

    it('409 DELIVERY_STATUS_TRANSITION_NOT_ALLOWED si salta estados', async () => {
      const delivery = await createDelivery({ order: await createOrder({ customer, status: 'ASSIGNED' }), courier });

      const body = expectError(await patch(delivery._id, 'DELIVERED'), 409, 'DELIVERY_STATUS_TRANSITION_NOT_ALLOWED');

      expect(body.details).to.deep.equal({ from: 'ASSIGNED', to: 'DELIVERED', allowed: ['IN_TRANSIT', 'CANCELLED'] });
    });

    it('409 ORDER_COURIER_REQUIRED si se asigna sin repartidor', async () => {
      const delivery = await createDelivery({ order: await createOrder({ customer }) });

      expectError(await patch(delivery._id, 'ASSIGNED'), 409, 'ORDER_COURIER_REQUIRED');
      expect((await getDelivery(delivery._id)).status).to.equal('WAITING_COURIER');
    });
  });

  describe('DELETE /api/deliveries/:did', () => {
    it('elimina una entrega sin repartidor y el pedido puede tener otra', async () => {
      const order = await createOrder({ customer });
      const delivery = await createDelivery({ order });

      const res = await api.delete(`/api/deliveries/${delivery._id}`);

      expect(res.status).to.equal(204);
      expect(res.text).to.equal('');
      expectError(await api.get(`/api/deliveries/${delivery._id}`), 404, 'DELIVERY_NOT_FOUND');
      expectSuccess(await postDelivery({ order: order._id }), 201);
    });

    it('404 DELIVERY_NOT_FOUND si la entrega no existe', async () => {
      expectError(await api.delete(`/api/deliveries/${NON_EXISTENT_ID}`), 404, 'DELIVERY_NOT_FOUND');
    });

    it('409 DELIVERY_DELETE_NOT_ALLOWED si está en curso', async () => {
      const delivery = await createDelivery({ order: await createOrder({ customer, status: 'IN_TRANSIT' }), courier });

      const body = expectError(await api.delete(`/api/deliveries/${delivery._id}`), 409, 'DELIVERY_DELETE_NOT_ALLOWED');

      expect(body.details).to.deep.equal({
        id: delivery._id,
        status: 'IN_TRANSIT',
        allowed: ['WAITING_COURIER', 'CANCELLED'],
      });
      expect((await getDelivery(delivery._id)).status).to.equal('IN_TRANSIT');
    });
  });
});
