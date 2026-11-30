import request from 'supertest';
import { expect } from 'chai';
import { createApp } from '../src/app.js';
import { clearDatabase } from './helpers/db.js';
import { expectSuccess, expectError } from './helpers/assertions.js';
import { buildOrderPayload, buildUserPayload } from './helpers/fixtures.js';
import { binaryParser, clearUploads, jpgFile } from './helpers/uploads.js';

// Flujo principal de ShipNow, de punta a punta y solo con la API (sin fixtures ni mocks), sobre la app
// tal como queda en producción: del alta del cliente a la entrega con su comprobante.
describe('Flujo completo de un envío', () => {
  const api = request(createApp({ internalEndpoints: false }));

  const clean = async () => {
    await clearDatabase();
    await clearUploads();
  };
  before(clean);
  after(clean);

  let customer;
  let courier;
  let order;
  let delivery;

  const track = async () => expectSuccess(await api.get(`/api/deliveries/tracking/${delivery.trackingCode}`), 200);
  const expectStatus = async (status) => {
    expect((await track()).status).to.equal(status);
    expect(expectSuccess(await api.get(`/api/orders/${order._id}`), 200).status).to.equal(status);
  };

  it('1. se registran el cliente y el repartidor', async () => {
    customer = expectSuccess(await api.post('/api/users').send(buildUserPayload({ email: 'cliente@mail.com' })), 201);
    const user = expectSuccess(await api.post('/api/users').send(buildUserPayload({ email: 'repartidor@mail.com' })), 201);
    courier = expectSuccess(await api.patch(`/api/users/${user._id}/role`).send({ role: 'COURIER' }), 200);

    expect(customer.role).to.equal('USER');
    expect(courier.role).to.equal('COURIER');
  });

  it('2. el cliente hace un pedido', async () => {
    order = expectSuccess(await api.post('/api/orders').send(buildOrderPayload(customer)), 201);

    expect(order.status).to.equal('PENDING');
    expect(order.customer._id).to.equal(customer._id);
  });

  it('3. se crea el envío, que espera un repartidor', async () => {
    delivery = expectSuccess(await api.post('/api/deliveries').send({ order: order._id }), 201);

    expect((await track()).status).to.equal('WAITING_COURIER');
  });

  it('4. todavía no puede salir ni entregarse', async () => {
    const patch = (status) => api.patch(`/api/deliveries/${delivery._id}/status`).send({ status });

    expectError(await patch('IN_TRANSIT'), 409, 'DELIVERY_STATUS_TRANSITION_NOT_ALLOWED');
    expectError(await patch('ASSIGNED'), 409, 'ORDER_COURIER_REQUIRED');
  });

  it('5. se asigna el repartidor', async () => {
    const payload = expectSuccess(
      await api.put(`/api/deliveries/${delivery._id}`).send({ courier: courier._id }),
      200
    );

    expect(payload.courier._id).to.equal(courier._id);
    await expectStatus('ASSIGNED');
  });

  it('6. el envío sale a la calle', async () => {
    expectSuccess(await api.patch(`/api/deliveries/${delivery._id}/status`).send({ status: 'IN_TRANSIT' }), 200);

    await expectStatus('IN_TRANSIT');
  });

  it('7. se sube el comprobante de entrega y se puede descargar', async () => {
    const file = jpgFile('puerta.jpg');
    const { proofs } = expectSuccess(
      await api.post(`/api/deliveries/${delivery._id}/proofs`).attach('proof', file.content, file.options),
      201
    );

    expect(proofs).to.have.lengthOf(1);
    const res = await api
      .get(`/api/deliveries/${delivery._id}/proofs/${proofs[0]._id}/file`)
      .buffer(true)
      .parse(binaryParser);
    expect(res.status).to.equal(200);
    expect(res.body.equals(file.content)).to.equal(true);
  });

  it('8. se entrega: el envío y el pedido terminan', async () => {
    expectSuccess(await api.patch(`/api/deliveries/${delivery._id}/status`).send({ status: 'DELIVERED' }), 200);

    await expectStatus('DELIVERED');
    expect((await track()).deliveredAt).to.be.a('string');
  });

  it('9. un envío entregado no se modifica ni se elimina', async () => {
    expectError(
      await api.put(`/api/deliveries/${delivery._id}`).send({ courier: courier._id }),
      409,
      'DELIVERY_UPDATE_NOT_ALLOWED'
    );
    expectError(await api.delete(`/api/deliveries/${delivery._id}`), 409, 'DELIVERY_DELETE_NOT_ALLOWED');
    expectError(
      await api.patch(`/api/orders/${order._id}/status`).send({ status: 'CANCELLED' }),
      409,
      'ORDER_STATUS_TRANSITION_NOT_ALLOWED'
    );
  });
});
