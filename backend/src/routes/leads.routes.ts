import { Router } from 'express';
import { leadsController } from '../controllers/leads.controller';
import { requirePermission } from '../middleware/permission.middleware';

const router = Router();

router.get('/stats', requirePermission('dashboard', 'overview', 'view'), (req, res) => leadsController.getDashboardStats(req, res));
router.get('/statuses', (req, res) => leadsController.getStatuses(req, res));
router.get('/sources', (req, res) => leadsController.getSources(req, res));
router.post('/sources', requirePermission('leads', 'all', 'create'), (req, res) => leadsController.createSource(req, res));
router.get('/batches', requirePermission('leads', 'all', 'view'), (req, res) => leadsController.getBatches(req, res));
router.get('/filter-agents', requirePermission('leads', 'all', 'view'), (req, res) => leadsController.getFilterAgents(req, res));
router.get('/analytics', requirePermission('leads', 'all', 'view'), (req, res) => leadsController.getAnalytics(req, res));
router.get('/', requirePermission('leads', 'all', 'view'), (req, res) => leadsController.list(req, res));
router.patch('/:id/remarks', requirePermission('leads', 'all', 'edit'), (req, res) => leadsController.updateRemarks(req, res));
router.get('/:id', requirePermission('leads', 'all', 'view'), (req, res) => leadsController.getById(req, res));
router.get('/:id/activities', requirePermission('leads', 'all', 'view'), (req, res) => leadsController.getActivities(req, res));
router.post('/', requirePermission('leads', 'all', 'create'), (req, res) => leadsController.create(req, res));
router.put('/:id', requirePermission('leads', 'all', 'edit'), (req, res) => leadsController.update(req, res));
router.patch('/:id', requirePermission('leads', 'all', 'edit'), (req, res) => leadsController.update(req, res));
router.delete('/:id', requirePermission('leads', 'all', 'delete'), (req, res) => leadsController.delete(req, res));
router.patch('/:id/assign', requirePermission('leads', 'assignment', 'assign'), (req, res) => leadsController.assign(req, res));
router.post('/bulk-assign', requirePermission('leads', 'assignment', 'assign'), (req, res) => leadsController.bulkAssign(req, res));
router.patch('/:id/convert', requirePermission('leads', 'all', 'edit'), (req, res) => leadsController.convert(req, res));
router.post('/:id/convert', requirePermission('leads', 'all', 'edit'), (req, res) => leadsController.convert(req, res));
router.patch('/:id/lost', requirePermission('leads', 'all', 'edit'), (req, res) => leadsController.markLost(req, res));

export default router;

