import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { sendError, sendSuccess } from '../utils/response';
import { getPublicFeedbackContext, submitPublicFeedback } from '../services/ticketFeedback.service';

const router = Router();

const submitFeedbackSchema = z.object({
  token: z.string().min(10, 'Feedback token is required'),
  rating: z.number().int().min(1, 'Rating must be between 1 and 5').max(5, 'Rating must be between 1 and 5'),
  feedback: z.string().max(1000).optional(),
});

// Public GET: Load ticket & agent details for signed feedback token
router.get('/', async (req: Request, res: Response) => {
  const token = typeof req.query.token === 'string' ? req.query.token.trim() : '';
  if (!token) {
    sendError(res, 'Missing feedback token', 400);
    return;
  }

  try {
    const context = await getPublicFeedbackContext(token);
    if (!context) {
      sendError(res, 'Ticket not found', 404);
      return;
    }
    sendSuccess(res, context);
  } catch {
    sendError(res, 'This feedback link is invalid or has expired', 400);
  }
});

// Public POST: Save client's 5-star agent rating & optional comment
router.post('/', async (req: Request, res: Response) => {
  const parsed = submitFeedbackSchema.safeParse({
    ...req.body,
    rating: req.body?.rating !== undefined ? Number(req.body.rating) : undefined,
  });

  if (!parsed.success) {
    sendError(res, 'Please select a valid 1 to 5 star rating', 400, parsed.error.flatten().fieldErrors as Record<string, string[]>);
    return;
  }

  try {
    const updated = await submitPublicFeedback(parsed.data);
    sendSuccess(res, updated, 'Thank you! Your feedback has been recorded.');
  } catch (err: any) {
    const msg = err?.message || 'Unable to submit feedback';
    sendError(res, msg.includes('Invalid') || msg.includes('jwt') ? 'This feedback link is invalid or has expired' : msg, 400);
  }
});

export default router;
