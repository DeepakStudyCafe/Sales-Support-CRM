import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { ensureExternalCrmPermissions } from '../config/externalCrmPermissions';
import { requirePermission } from '../middleware/permission.middleware';
import { externalCrmService } from '../services/externalCrm.service';
import { AllPaymentsConfigError, AllPaymentsUpstreamError } from '../services/allPayments.service';
import { sendError } from '../utils/response';

const router = Router();

const tallyPatchSchema = z.object({
  isContacted: z.boolean(),
  responseText: z.string().max(4000).optional().nullable(),
});

const partnerPatchSchema = z.object({
  isContacted: z.boolean(),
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
  sendError(res, (err as Error)?.message || 'Failed to reach External Inquiries API', 502);
}

// ==========================================
// MODULE 3: TALLY ENQUIRE (/tally-partner)
// ==========================================
router.get(
  '/tally-partner',
  requirePermission('tally-enquire', 'all', 'view'),
  async (_req: Request, res: Response) => {
    try {
      await ensureExternalCrmPermissions();
      const data = await externalCrmService.getTallyInquiries();
      res.status(200).json(data);
    } catch (err) {
      handleProxyError(res, err);
    }
  }
);

router.patch(
  '/tally-partner/:id',
  requirePermission('tally-enquire', 'all', 'edit'),
  async (req: Request, res: Response) => {
    const parsed = tallyPatchSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, 'isContacted boolean is required', 400);
      return;
    }
    try {
      await ensureExternalCrmPermissions();
      const data = await externalCrmService.updateTallyInquiry(req.params.id, parsed.data);
      res.status(200).json(data);
    } catch (err) {
      handleProxyError(res, err);
    }
  }
);

router.delete(
  '/tally-partner/:id',
  requirePermission('tally-enquire', 'all', 'delete'),
  async (req: Request, res: Response) => {
    try {
      await ensureExternalCrmPermissions();
      const data = await externalCrmService.deleteTallyInquiry(req.params.id);
      res.status(200).json(data);
    } catch (err) {
      handleProxyError(res, err);
    }
  }
);

// ==========================================
// MODULE 4: PARTNER ENQUIRE (/partner)
// ==========================================
router.get(
  '/partner',
  requirePermission('partner-enquire', 'all', 'view'),
  async (_req: Request, res: Response) => {
    try {
      await ensureExternalCrmPermissions();
      const data = await externalCrmService.getPartnerInquiries();
      res.status(200).json(data);
    } catch (err) {
      handleProxyError(res, err);
    }
  }
);

router.patch(
  '/partner/:id',
  requirePermission('partner-enquire', 'all', 'edit'),
  async (req: Request, res: Response) => {
    const parsed = partnerPatchSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, 'isContacted boolean is required', 400);
      return;
    }
    try {
      await ensureExternalCrmPermissions();
      const data = await externalCrmService.updatePartnerInquiry(req.params.id, parsed.data);
      res.status(200).json(data);
    } catch (err) {
      handleProxyError(res, err);
    }
  }
);

export default router;
