import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { getPool, sql } from '../config/database';
import { ensureCustomPaymentLinksPermissions } from '../config/customPaymentLinksPermissions';
import { requirePermission } from '../middleware/permission.middleware';
import {
  AllPaymentsConfigError,
  AllPaymentsUpstreamError,
} from '../services/allPayments.service';
import {
  ALLOWED_FIXED_LINK_AMOUNTS,
  CrmActorInfo,
  customPaymentLinksService,
} from '../services/customPaymentLinks.service';
import { sendError } from '../utils/response';

const router = Router();

const createLinkSchema = z
  .object({
    paymentType: z.enum(['FIXED', 'CUSTOMER_ENTERED']),
    baseAmountInr: z.number().optional(),
    description: z
      .string()
      .trim()
      .min(3, 'Description must be at least 3 characters')
      .max(500, 'Description must be at most 500 characters'),
    expiresAt: z.string().min(1, 'Expiry date and time is required'),
  })
  .superRefine((data, ctx) => {
    if (data.paymentType === 'FIXED') {
      if (
        data.baseAmountInr === undefined ||
        !(ALLOWED_FIXED_LINK_AMOUNTS as readonly number[]).includes(Number(data.baseAmountInr))
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['baseAmountInr'],
          message: `Fixed amount must be one of: ${ALLOWED_FIXED_LINK_AMOUNTS.join(', ')}`,
        });
      }
    }

    const parsedMs = Date.parse(data.expiresAt);
    if (!Number.isFinite(parsedMs)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['expiresAt'],
        message: 'Expiry must be a valid ISO-8601 date and time',
      });
      return;
    }

    const nowMs = Date.now();
    if (parsedMs < nowMs + 60 * 1000) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['expiresAt'],
        message: 'Expiry must be at least 1 minute in the future',
      });
    }
    if (parsedMs > nowMs + 365 * 24 * 60 * 60 * 1000) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['expiresAt'],
        message: 'Expiry cannot exceed 365 days in the future',
      });
    }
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
  const msg =
    (err as Error)?.message || 'Failed to communicate with External Custom Payment Links API';
  sendError(res, msg, 502);
}

async function resolveCrmActor(req: Request): Promise<CrmActorInfo> {
  const user = req.user;
  if (!user) return {};

  let fullName = '';
  try {
    const pool = getPool();
    const res = await pool
      .request()
      .input('id', sql.UniqueIdentifier, user.userId)
      .query<{ first_name: string | null; last_name: string | null }>(
        'SELECT TOP 1 first_name, last_name FROM users WHERE id = @id'
      );
    const row = res?.recordset?.[0];
    if (row) {
      fullName = `${row.first_name || ''} ${row.last_name || ''}`.trim();
    }
  } catch {
    // Non-fatal fallback to email if DB lookup unavailable
  }

  return {
    id: user.userId,
    fullName: fullName || user.email,
    email: user.email,
    roleName: user.roleName,
  };
}

// List custom payment links + summary metrics
router.get(
  '/',
  requirePermission('custom-payment-links', 'all', 'view'),
  async (req: Request, res: Response) => {
    try {
      await ensureCustomPaymentLinksPermissions();
      const actor = await resolveCrmActor(req);
      const upstream = await customPaymentLinksService.listLinks(
        req.query as Record<string, string>,
        actor
      );
      res.status(200).json(upstream);
    } catch (err) {
      handleProxyError(res, err);
    }
  }
);

// Creator summary report (must be defined before /:id)
router.get(
  '/reports/summary',
  requirePermission('custom-payment-links', 'all', 'view'),
  async (req: Request, res: Response) => {
    try {
      await ensureCustomPaymentLinksPermissions();
      const actor = await resolveCrmActor(req);
      const upstream = await customPaymentLinksService.getCreatorSummary(actor);
      res.status(200).json(upstream);
    } catch (err) {
      handleProxyError(res, err);
    }
  }
);

// Create a custom payment link
router.post(
  '/',
  requirePermission('custom-payment-links', 'all', 'create'),
  async (req: Request, res: Response) => {
    const parsed = createLinkSchema.safeParse(req.body || {});
    if (!parsed.success) {
      const firstErr =
        parsed.error.issues[0]?.message || 'Invalid custom payment link parameters';
      sendError(
        res,
        firstErr,
        400,
        parsed.error.flatten().fieldErrors as Record<string, string[]>
      );
      return;
    }

    try {
      await ensureCustomPaymentLinksPermissions();
      const actor = await resolveCrmActor(req);
      const upstream = await customPaymentLinksService.createLink(parsed.data, actor);
      res.status(201).json(upstream);
    } catch (err) {
      handleProxyError(res, err);
    }
  }
);

// Get single link details + audit logs
router.get(
  '/:id',
  requirePermission('custom-payment-links', 'all', 'view'),
  async (req: Request, res: Response) => {
    try {
      await ensureCustomPaymentLinksPermissions();
      const actor = await resolveCrmActor(req);
      const upstream = await customPaymentLinksService.getLinkById(req.params.id, actor);
      res.status(200).json(upstream);
    } catch (err) {
      handleProxyError(res, err);
    }
  }
);

// Get customer payments & attempts for a specific link
router.get(
  '/:id/customers',
  requirePermission('custom-payment-links', 'all', 'view'),
  async (req: Request, res: Response) => {
    try {
      await ensureCustomPaymentLinksPermissions();
      const actor = await resolveCrmActor(req);
      const upstream = await customPaymentLinksService.getLinkCustomers(
        req.params.id,
        req.query as Record<string, string>,
        actor
      );
      res.status(200).json(upstream);
    } catch (err) {
      handleProxyError(res, err);
    }
  }
);

// Cancel an active custom payment link
router.post(
  '/:id/cancel',
  requirePermission('custom-payment-links', 'all', 'cancel'),
  async (req: Request, res: Response) => {
    try {
      await ensureCustomPaymentLinksPermissions();
      const actor = await resolveCrmActor(req);
      const upstream = await customPaymentLinksService.cancelLink(req.params.id, actor);
      res.status(200).json(upstream);
    } catch (err) {
      handleProxyError(res, err);
    }
  }
);

export default router;
