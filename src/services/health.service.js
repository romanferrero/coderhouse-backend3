import config from '../config/index.js';
import { getDatabaseStatus } from '../db/connection.js';

// Estado de la API. Solo datos no sensibles: nada de versiones, host, URI de la base ni variables de entorno.
class HealthService {
  getStatus() {
    const database = getDatabaseStatus();
    return {
      status: database === 'connected' ? 'ok' : 'error',
      environment: config.nodeEnv,
      uptime: Math.round(process.uptime()), // segundos desde que arrancó el proceso
      timestamp: new Date().toISOString(),
      database,
    };
  }
}

export default new HealthService();
