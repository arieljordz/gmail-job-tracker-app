import { Router } from 'express';
import * as applications from '../controllers/applicationController.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { validate } from '../middleware/validate.js';
import {
  changeStatusBody,
  createApplicationBody,
  listApplicationsQuery,
  objectIdParams,
  updateApplicationBody,
} from '../schemas/applications.js';

const router = Router();

router.use(requireAuth);

router.get('/', validate({ query: listApplicationsQuery }), applications.list);
router.post('/', validate({ body: createApplicationBody }), applications.create);
// Before /:id so "board" isn't read as an id.
router.get('/board', applications.board);
router.get('/export.csv', validate({ query: listApplicationsQuery }), applications.exportCsv);
router.get('/:id', validate({ params: objectIdParams }), applications.get);
router.patch('/:id', validate({ params: objectIdParams, body: updateApplicationBody }), applications.update);
router.patch('/:id/status', validate({ params: objectIdParams, body: changeStatusBody }), applications.changeStatus);
router.get('/:id/events', validate({ params: objectIdParams }), applications.events);
router.delete('/:id', validate({ params: objectIdParams }), applications.remove);

export default router;
