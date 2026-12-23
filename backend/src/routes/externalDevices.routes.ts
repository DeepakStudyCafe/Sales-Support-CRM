import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { ensureExternalCrmPermissions } from '../config/externalCrmPermissions';
import { requirePermission } from '../middleware/permission.middleware';
import { externalCrmService } from '../services/externalCrm.service';
import { AllPaymentsConfigError, AllPaymentsUpstreamError } from '../services/allPayments.service';
import { sendError } from '../utils/response';

const router = Router();

const deviceTypeSchema = z.object({
  deviceType: z.enum(['Server', 'Client', 'Remote']),
});

function handleProxyError(res: Response, err: unknown): void {
  if (err instanceof AllPaymentsConfigError) {
    sendError(res, err.message, 503);
    return;
  }
  if (err instanceof AllPaymentsUpstreamError) {
    sendError(res, err.message, err.statusCode);
    return;
  }
  sendError(res, (err as Error)?.message || 'Failed to reach External Device API', 502);
}

router.get(
  '/',
  requirePermission('external-devices', 'all', 'view'),
  async (req: Request, res: Response) => {
    try {
      await ensureExternalCrmPermissions();
      const data = await externalCrmService.getDevices(req.query as Record<string, any>);
      res.status(200).json(data);
    } catch (err) {
      handleProxyError(res, err);
    }
  }
);

router.get(
  '/stats',
  requirePermission('external-devices', 'all', 'view'),
  async (_req: Request, res: Response) => {
    try {
      await ensureExternalCrmPermissions();
      const data = await externalCrmService.getDeviceStats();
      res.status(200).json(data);
    } catch (err) {
      handleProxyError(res, err);
    }
  }
);

router.get(
  '/versions',
  requirePermission('external-devices', 'all', 'view'),
  async (req: Request, res: Response) => {
    try {
      await ensureExternalCrmPermissions();
      const data = await externalCrmService.getDeviceVersions(req.query as Record<string, any>);
      res.status(200).json(data);
    } catch (err) {
      handleProxyError(res, err);
    }
  }
);

router.get(
  '/export',
  requirePermission('external-devices', 'all', 'export'),
  async (req: Request, res: Response) => {
    try {
      await ensureExternalCrmPermissions();
      const data = await externalCrmService.exportDevices(req.query as Record<string, any>);
      res.status(200).json(data);
    } catch (err) {
      handleProxyError(res, err);
    }
  }
);

router.patch(
  '/:id/type',
  requirePermission('external-devices', 'all', 'edit'),
  async (req: Request, res: Response) => {
    const parsed = deviceTypeSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, 'deviceType must be Server, Client, or Remote', 400);
      return;
    }
    try {
      await ensureExternalCrmPermissions();
      const data = await externalCrmService.updateDeviceType(req.params.id, parsed.data.deviceType);
      res.status(200).json(data);
    } catch (err) {
      handleProxyError(res, err);
    }
  }
);

router.delete(
  '/:id',
  requirePermission('external-devices', 'all', 'delete'),
  async (req: Request, res: Response) => {
    try {
      await ensureExternalCrmPermissions();
      const data = await externalCrmService.deleteDevice(req.params.id);
      res.status(200).json(data);
    } catch (err) {
      handleProxyError(res, err);
    }
  }
);

export default router;
