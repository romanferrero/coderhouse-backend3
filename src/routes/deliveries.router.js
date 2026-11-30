import { Router } from 'express';
import deliveryController from '../controllers/delivery.controller.js';
import { uploadDeliveryProof } from '../config/multer.config.js';

const router = Router();

router.get('/', deliveryController.getAll);
router.post('/', deliveryController.create);

// Seguimiento público por código (antes que /:did, para que "tracking" no se tome como un id)
router.get('/tracking/:trackingCode', deliveryController.track);

router.get('/:did', deliveryController.getById);
router.put('/:did', deliveryController.update);
router.patch('/:did/status', deliveryController.changeStatus);
router.delete('/:did', deliveryController.delete);

// Comprobantes de la entrega (multipart/form-data, campo "proof")
router.post('/:did/proofs', uploadDeliveryProof, deliveryController.uploadProof);
router.get('/:did/proofs', deliveryController.getProofs);
router.get('/:did/proofs/:proofId/file', deliveryController.downloadProof);

export default router;
