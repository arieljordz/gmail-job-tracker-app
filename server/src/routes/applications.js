import { Router } from 'express';
import * as applications from '../controllers/applicationController.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { validate } from '../middleware/validate.js';
import {
  createApplicationBody,
  listApplicationsQuery,
  objectIdParams,
  updateApplicationBody,
} from '../schemas/applications.js';

const router = Router();

router.use(requireAuth);

router.get('/', validate({ query: listApplicationsQuery }), applications.list);
router.post('/', validate({ body: createApplicationBody }), applications.create);
router.get('/:id', validate({ params: objectIdParams }), applications.get);
router.patch('/:id', validate({ params: objectIdParams, body: updateApplicationBody }), applications.update);
router.delete('/:id', validate({ params: objectIdParams }), applications.remove);

export default router;
