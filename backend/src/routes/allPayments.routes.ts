import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { ensureAllPaymentsPermissions } from '../config/allPaymentsPermissions';
import { requirePermission } from '../middleware/permission.middleware';
import { authService } from '../services/auth.service';
import {
  allPaymentsService,
  AllPaymentsConfigError,
  AllPaymentsUpstreamError,
} from '../services/allPayments.service';
import { sendError } from '../utils/response';

const router = Router();

const syncBodySchema = z.object({
  gateway: z.string().max(60).optional(),
  mode: z.string().max(40).optional(),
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
  const msg = (err as Error)?.message || 'Failed to communicate with External Payments API';
  sendError(res, msg, 502);
}

async function userCanViewFinancialSummary(req: Request): Promise<boolean> {
  if (!req.user) return false;
  if (req.user.roleName === 'Super Admin') return true;
  return authService.hasPermission(
    req.user.userId,
    req.user.roleName,
    'all-payments-logs',
    'all',
    'summary'
  );
}

// List paginated payment logs + filtered KPI summary (live proxy, zero DB persistence)
router.get(
  '/',
  requirePermission('all-payments-logs', 'all', 'view'),
  async (req: Request, res: Response) => {
    try {
      await ensureAllPaymentsPermissions();
      const [upstream, canViewSummary] = await Promise.all([
        allPaymentsService.getPayments(req.query as Record<string, string>),
        userCanViewFinancialSummary(req),
      ]);

      res.status(200).json({
        ...upstream,
        summary: canViewSummary ? upstream.summary ?? null : null,
      });
    } catch (err) {
      handleProxyError(res, err);
    }
  }
);

// Filtered financial KPI summary only
router.get(
  '/summary',
  requirePermission('all-payments-logs', 'all', 'summary'),
  async (req: Request, res: Response) => {
    try {
      await ensureAllPaymentsPermissions();
      const upstream = await allPaymentsService.getSummary(req.query as Record<string, string>);
      res.status(200).json(upstream);
    } catch (err) {
      handleProxyError(res, err);
    }
  }
);

// Safe gateway list ({ id, configured }) without secrets
router.get(
  '/gateways',
  requirePermission('all-payments-logs', 'all', 'view'),
  async (_req: Request, res: Response) => {
    try {
      await ensureAllPaymentsPermissions();
      const gateways = await allPaymentsService.getGateways();
      res.status(200).json({ success: true, gateways });
    } catch (err) {
      handleProxyError(res, err);
    }
  }
);

// Export filtered or checkbox-selected rows (JSON for .xlsx or CSV)
router.get(
  '/export',
  requirePermission('all-payments-logs', 'all', 'export'),
  async (req: Request, res: Response) => {
    try {
      await ensureAllPaymentsPermissions();
      const result = await allPaymentsService.exportPayments(req.query as Record<string, string>);
      if (result.format === 'csv') {
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="all-payments-export.csv"');
        res.status(200).send(result.payload);
        return;
      }
      res.status(200).json(result.payload);
    } catch (err) {
      handleProxyError(res, err);
    }
  }
);

// Trigger live Razorpay payment sync upstream
router.post(
  '/sync',
  requirePermission('all-payments-logs', 'all', 'sync'),
  async (req: Request, res: Response) => {
    const parsed = syncBodySchema.safeParse(req.body || {});
    if (!parsed.success) {
      sendError(res, 'Invalid sync parameters', 400);
      return;
    }

    try {
      await ensureAllPaymentsPermissions();
      const [upstream, canViewSummary] = await Promise.all([
        allPaymentsService.syncPayments(parsed.data),
        userCanViewFinancialSummary(req),
      ]);

      res.status(200).json({
        ...upstream,
        summary: canViewSummary ? upstream.summary ?? undefined : undefined,
      });
    } catch (err) {
      handleProxyError(res, err);
    }
  }
);

export default router;
