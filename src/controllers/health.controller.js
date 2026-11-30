import healthService from '../services/health.service.js';
import { HTTP_STATUS } from '../constants/index.js';

// Para monitoreo (HEALTHCHECK de Docker, balanceadores): 200 si la API está lista para atender,
// 503 si perdió la conexión con MongoDB.
class HealthController {
  constructor(service) {
    this.service = service;
  }

  check = (req, res) => {
    const health = this.service.getStatus();
    res.status(health.status === 'ok' ? HTTP_STATUS.OK : HTTP_STATUS.SERVICE_UNAVAILABLE).json(health);
  };
}

export default new HealthController(healthService);
