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

const safeIdRegex = /^[A-Za-z0-9_-]{1,64}$/;

const createUserSchema = z.object({
  username: z.string().trim().min(1, 'Username is required').max(120),
  password: z.string().trim().min(1, 'Password is required').max(200),
  fullName: z.string().trim().max(150).optional().default(''),
  email: z.string().trim().max(200).optional().default(''),
  mobile: z.string().trim().max(40).optional().default(''),
  profession: z.string().trim().max(120).optional().default(''),
  state: z.string().trim().max(120).optional().default(''),
  allowedDeviceLimit: z.coerce.number().int().min(1).max(100).optional().default(1),
});

const updateUserSchema = z.object({
  username: z.string().trim().min(1, 'Username is required').max(120),
  password: z.string().max(200).optional(),
  fullName: z.string().trim().max(150).optional().default(''),
  email: z.string().trim().max(200).optional().default(''),
  mobile: z.string().trim().max(40).optional().default(''),
  profession: z.string().trim().max(120).optional().default(''),
  state: z.string().trim().max(120).optional().default(''),
  allowedDeviceLimit: z.coerce.number().int().min(1).max(100).optional().default(1),
});

const grantPremiumSchema = z.object({
  planIds: z.array(z.union([z.number().int().positive(), z.string().trim().min(1)])).min(1, 'At least one planId is required'),
  expiryDate: z.string().trim().nullable().optional(),
  razorpayPaymentId: z.string().trim().max(120).optional().default(''),
  isPartialPayment: z.boolean().optional().default(false),
  partialPaymentDetails: z.string().trim().max(500).optional().default(''),
  sendEmail: z.boolean().optional().default(true),
});

const extendTrialSchema = z
  .object({
    newExpiryDate: z.string().trim().optional(),
    newExpiry: z.string().trim().optional(),
    pdfScannedLimit: z.coerce.number().int().min(0).max(1000000).optional(),
    pdfLimit: z.coerce.number().int().min(0).max(1000000).optional(),
    bankPdfScannedLimit: z.coerce.number().int().min(0).max(1000000).optional(),
    bankLimit: z.coerce.number().int().min(0).max(1000000).optional(),
    resetScans: z.boolean().optional().default(false),
    sendEmail: z.boolean().optional().default(true),
  })
  .refine((v) => Boolean((v.newExpiryDate || v.newExpiry || '').trim()), {
    message: 'newExpiryDate is required',
  });

function validateIdParam(id: string | undefined, res: Response): string | null {
  const val = String(id || '').trim();
  if (!safeIdRegex.test(val)) {
    sendError(res, 'Invalid external user identifier', 400);
    return null;
  }
  return val;
}

function handleProxyError(res: Response, err: unknown): void {
  if (err instanceof AllPaymentsConfigError) {
    sendError(res, err.message, 503);
    return;
  }
  if (err instanceof AllPaymentsUpstreamError) {
    sendError(res, err.message, err.statusCode);
    return;
  }
  sendError(res, (err as Error)?.message || 'Failed to reach External Users API', 502);
}

router.get(
  '/',
  requirePermission('external-users', 'all', 'view'),
  async (req: Request, res: Response) => {
    try {
      await ensureExternalCrmPermissions();
      const data = await externalCrmService.getUsers(req.query as Record<string, any>);
      res.status(200).json(data);
    } catch (err) {
      handleProxyError(res, err);
    }
  }
);

router.get(
  '/plans',
  requirePermission('external-users', 'all', 'view'),
  async (_req: Request, res: Response) => {
    try {
      await ensureExternalCrmPermissions();
      const data = await externalCrmService.getPlans();
      res.status(200).json(data);
    } catch (err) {
      handleProxyError(res, err);
    }
  }
);

router.get(
  '/export/excel',
  requirePermission('external-users', 'all', 'export'),
  async (req: Request, res: Response) => {
    try {
      await ensureExternalCrmPermissions();
      const result = await externalCrmService.exportUsersExcel(req.query as Record<string, any>);
      res.setHeader('Content-Type', result.contentType);
      res.setHeader('Content-Disposition', result.contentDisposition);
      res.status(200).send(result.buffer);
    } catch (err) {
      handleProxyError(res, err);
    }
  }
);

router.get(
  '/:id',
  requirePermission('external-users', 'all', 'view'),
  async (req: Request, res: Response) => {
    const id = validateIdParam(req.params.id, res);
    if (!id) return;
    try {
      await ensureExternalCrmPermissions();
      const data = await externalCrmService.getUserById(id);
      res.status(200).json(data);
    } catch (err) {
      handleProxyError(res, err);
    }
  }
);

router.post(
  '/',
  requirePermission('external-users', 'all', 'create'),
  async (req: Request, res: Response) => {
    const parsed = createUserSchema.safeParse(req.body || {});
    if (!parsed.success) {
      sendError(res, parsed.error.issues[0]?.message || 'Invalid user payload', 400);
      return;
    }
    try {
      await ensureExternalCrmPermissions();
      const data = await externalCrmService.createUser(parsed.data);
      res.status(201).json(data);
    } catch (err) {
      handleProxyError(res, err);
    }
  }
);

router.put(
  '/:id',
  requirePermission('external-users', 'all', 'edit'),
  async (req: Request, res: Response) => {
    const id = validateIdParam(req.params.id, res);
    if (!id) return;
    const parsed = updateUserSchema.safeParse(req.body || {});
    if (!parsed.success) {
      sendError(res, parsed.error.issues[0]?.message || 'Invalid user update payload', 400);
      return;
    }
    try {
      await ensureExternalCrmPermissions();
      const cleanBody: Record<string, any> = { ...parsed.data };
      if (!cleanBody.password || !String(cleanBody.password).trim()) {
        delete cleanBody.password;
      } else {
        cleanBody.password = String(cleanBody.password).trim();
      }
      const data = await externalCrmService.updateUser(id, cleanBody);
      res.status(200).json(data);
    } catch (err) {
      handleProxyError(res, err);
    }
  }
);

router.patch(
  '/:id/toggle-status',
  requirePermission('external-users', 'all', 'edit'),
  async (req: Request, res: Response) => {
    const id = validateIdParam(req.params.id, res);
    if (!id) return;
    try {
      await ensureExternalCrmPermissions();
      const data = await externalCrmService.toggleUserStatus(id);
      res.status(200).json(data);
    } catch (err) {
      handleProxyError(res, err);
    }
  }
);

router.patch(
  '/:id/toggle-premium',
  requirePermission('external-users', 'all', 'membership'),
  async (req: Request, res: Response) => {
    const id = validateIdParam(req.params.id, res);
    if (!id) return;
    try {
      await ensureExternalCrmPermissions();
      const data = await externalCrmService.toggleUserPremium(id);
      res.status(200).json(data);
    } catch (err) {
      handleProxyError(res, err);
    }
  }
);

router.post(
  '/:id/grant-premium',
  requirePermission('external-users', 'all', 'membership'),
  async (req: Request, res: Response) => {
    const id = validateIdParam(req.params.id, res);
    if (!id) return;
    const parsed = grantPremiumSchema.safeParse(req.body || {});
    if (!parsed.success) {
      sendError(res, parsed.error.issues[0]?.message || 'Invalid grant membership payload', 400);
      return;
    }
    try {
      await ensureExternalCrmPermissions();
      const data = await externalCrmService.grantUserPremium(id, parsed.data);
      res.status(200).json(data);
    } catch (err) {
      handleProxyError(res, err);
    }
  }
);

router.post(
  '/:id/extend-trial',
  requirePermission('external-users', 'all', 'membership'),
  async (req: Request, res: Response) => {
    const id = validateIdParam(req.params.id, res);
    if (!id) return;
    const parsed = extendTrialSchema.safeParse(req.body || {});
    if (!parsed.success) {
      sendError(res, parsed.error.issues[0]?.message || 'Invalid extend trial payload', 400);
      return;
    }
    try {
      await ensureExternalCrmPermissions();
      const data = await externalCrmService.extendUserTrial(id, parsed.data);
      res.status(200).json(data);
    } catch (err) {
      handleProxyError(res, err);
    }
  }
);

router.patch(
  '/:id/devices/:deviceId/type',
  requirePermission('external-users', 'all', 'edit'),
  async (req: Request, res: Response) => {
    const id = validateIdParam(req.params.id, res);
    const deviceId = validateIdParam(req.params.deviceId, res);
    if (!id || !deviceId) return;
    const parsed = deviceTypeSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, 'deviceType must be Server, Client, or Remote', 400);
      return;
    }
    try {
      await ensureExternalCrmPermissions();
      const data = await externalCrmService.updateUserDeviceType(
        id,
        deviceId,
        parsed.data.deviceType
      );
      res.status(200).json(data);
    } catch (err) {
      handleProxyError(res, err);
    }
  }
);

router.delete(
  '/:id/devices/:deviceId',
  requirePermission('external-users', 'all', 'delete'),
  async (req: Request, res: Response) => {
    const id = validateIdParam(req.params.id, res);
    const deviceId = validateIdParam(req.params.deviceId, res);
    if (!id || !deviceId) return;
    try {
      await ensureExternalCrmPermissions();
      const data = await externalCrmService.deleteUserDevice(id, deviceId);
      res.status(200).json(data);
    } catch (err) {
      handleProxyError(res, err);
    }
  }
);

export default router;
