import { Worker, Job, ConnectionOptions } from 'bullmq';
import { getPool, sql } from '../config/database';
import { env } from '../config/environment';
import { ivrService } from '../integrations/ivr.service';
import {
  campaignsQueue,
  initializeQueues,
  buildBullMqConnectionOptions,
  isCampaignQueueAvailable,
} from './queue.setup';
import { getRedis, isRedisReady, waitForRedisReady, pingRedis } from '../config/redis';
import { logger } from '../utils/logger';

export interface CampaignDialJobData {
  campaignId: string;
  contactId: string;
  agentUserId: string;
  customerPhone: string;
  attempt: number;
  dryRun?: boolean;
}

export interface CampaignJobExecutionResult {
  processed: boolean;
  reason?: string;
  contactStatus: 'Completed' | 'Pending' | 'Failed' | 'Skipped';
  callId?: string;
  ivrCallId?: string;
  dryRun: boolean;
  providerCalled: boolean;
}

export type DialDispatcher = (params: {
  agentExtension: string;
  did: string;
  customerPhone: string;
  customId: string;
}) => Promise<{ success: boolean; callId?: string; message?: string }>;

const activeCampaignContactLocks = new Set<string>();
let campaignWorker: Worker<CampaignDialJobData> | null = null;
let workerInitPromise: Promise<Worker<CampaignDialJobData> | null> | null = null;
let readyListenerAttached = false;
let isWorkerShuttingDown = false;
let redisReadyHandlerRef: (() => void) | null = null;

export function clearCampaignWorkerLocksForTest(): void {
  activeCampaignContactLocks.clear();
}

export function isWithinCallingWindow(startHHMM: string, endHHMM: string, nowDate: Date = new Date()): boolean {
  // Convert to Asia/Kolkata HH:MM
  const istStr = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(nowDate);
  const [hh, mm] = istStr.split(':').map(Number);
  const curMins = hh * 60 + mm;

  const [sh, sm] = String(startHHMM || '09:00').split(':').map(Number);
  const [eh, em] = String(endHHMM || '18:00').split(':').map(Number);
  const startMins = sh * 60 + sm;
  const endMins = eh * 60 + em;
  if (!Number.isFinite(startMins) || !Number.isFinite(endMins)) return true;
  if (endMins < startMins) {
    return curMins >= startMins || curMins <= endMins;
  }
  return curMins >= startMins && curMins <= endMins;
}

/**
 * Processes a single progressive/power campaign dial job safely with:
 * - Campaign Active state verification
 * - Calling window enforcement (bypassable only via explicit ignoreWindowForTest flag)
 * - In-memory duplicate job lock (campaignId:contactId)
 * - Agent availability & valid mapped extension/DID checks
 * - Max-attempt retry / terminal failure transitions
 * - Strict dryRun guarantee (never touches live provider when dryRun is true)
 */
export async function processCampaignDialJob(
  data: CampaignDialJobData,
  options?: {
    dispatcher?: DialDispatcher;
    ignoreCallingWindow?: boolean;
  }
): Promise<CampaignJobExecutionResult> {
  const lockKey = `${data.campaignId}:${data.contactId}`;
  if (activeCampaignContactLocks.has(lockKey)) {
    return {
      processed: false,
      reason: 'Duplicate job blocked: contact is already being dialed in another worker task',
      contactStatus: 'Skipped',
      dryRun: Boolean(data.dryRun),
      providerCalled: false,
    };
  }

  activeCampaignContactLocks.add(lockKey);
  try {
    const pool = getPool();
    const campRes = await pool
      .request()
      .input('id', sql.UniqueIdentifier, data.campaignId)
      .query<{
        id: string;
        status: string;
        calling_window_start: string;
        calling_window_end: string;
        max_attempts: number;
      }>('SELECT id, status, calling_window_start, calling_window_end, max_attempts FROM call_campaigns WHERE id = @id');

    const campaign = campRes.recordset[0];
    if (!campaign || campaign.status !== 'Active') {
      return {
        processed: false,
        reason: `Campaign is not Active (status=${campaign?.status ?? 'missing'})`,
        contactStatus: 'Skipped',
        dryRun: Boolean(data.dryRun),
        providerCalled: false,
      };
    }

    if (!options?.ignoreCallingWindow && !isWithinCallingWindow(campaign.calling_window_start, campaign.calling_window_end)) {
      return {
        processed: false,
        reason: `Outside campaign calling window (${campaign.calling_window_start}-${campaign.calling_window_end} IST)`,
        contactStatus: 'Pending',
        dryRun: Boolean(data.dryRun),
        providerCalled: false,
      };
    }

    const contactRes = await pool
      .request()
      .input('id', sql.UniqueIdentifier, data.contactId)
      .input('campaign_id', sql.UniqueIdentifier, data.campaignId)
      .query<{
        id: string;
        lead_id: string | null;
        customer_id: string | null;
        phone: string;
        status: string;
        attempts: number;
      }>(`
        SELECT id, lead_id, customer_id, phone, status, attempts
        FROM campaign_contacts
        WHERE id = @id AND campaign_id = @campaign_id
      `);

    const contact = contactRes.recordset[0];
    if (!contact) {
      return {
        processed: false,
        reason: 'Campaign contact not found',
        contactStatus: 'Skipped',
        dryRun: Boolean(data.dryRun),
        providerCalled: false,
      };
    }
    if (contact.status === 'Completed' || contact.status === 'Failed') {
      return {
        processed: false,
        reason: `Contact already finalized (${contact.status})`,
        contactStatus: contact.status,
        dryRun: Boolean(data.dryRun),
        providerCalled: false,
      };
    }
    if (contact.attempts >= campaign.max_attempts) {
      await pool
        .request()
        .input('id', sql.UniqueIdentifier, contact.id)
        .query("UPDATE campaign_contacts SET status = 'Failed', last_outcome = 'Max attempts exhausted', updated_at = GETUTCDATE() WHERE id = @id");
      return {
        processed: false,
        reason: 'Max attempts exhausted',
        contactStatus: 'Failed',
        dryRun: Boolean(data.dryRun),
        providerCalled: false,
      };
    }

    const digits = String(contact.phone || data.customerPhone || '').replace(/\D/g, '');
    if (digits.length < 10) {
      await pool
        .request()
        .input('id', sql.UniqueIdentifier, contact.id)
        .query("UPDATE campaign_contacts SET status = 'Failed', last_outcome = 'Invalid phone number', updated_at = GETUTCDATE() WHERE id = @id");
      return {
        processed: false,
        reason: 'Invalid contact phone number',
        contactStatus: 'Failed',
        dryRun: Boolean(data.dryRun),
        providerCalled: false,
      };
    }

    // Verify agent availability and mapped extension/DID (no silent fallback)
    const agentRes = await pool
      .request()
      .input('user_id', sql.UniqueIdentifier, data.agentUserId)
      .query<{
        user_active: boolean;
        ivr_extension: string | null;
        ia_extension: string | null;
        did_number: string | null;
        ia_active: boolean | null;
      }>(`
        SELECT u.is_active AS user_active, u.ivr_extension, ia.extension AS ia_extension, ia.did_number, ia.is_active AS ia_active
        FROM users u
        LEFT JOIN ivr_agents ia ON ia.user_id = u.id
        WHERE u.id = @user_id AND u.deleted_at IS NULL
      `);

    const ag = agentRes.recordset[0];
    const agentExt = (ag?.ia_extension || ag?.ivr_extension || '').trim();
    const agentDid = (ag?.did_number || '').trim();
    if (!ag || !ag.user_active || ag.ia_active === false || !agentExt || !agentDid) {
      return {
        processed: false,
        reason: 'Assigned agent is unavailable or missing IVR extension/DID mapping',
        contactStatus: 'Pending',
        dryRun: Boolean(data.dryRun),
        providerCalled: false,
      };
    }

    const nextAttempt = contact.attempts + 1;
    const isDryRun = Boolean(data.dryRun);

    const callRes = await pool
      .request()
      .input('caller_number', sql.NVarChar, agentExt)
      .input('customer_number', sql.NVarChar, contact.phone)
      .input('did_number', sql.NVarChar, agentDid)
      .input('direction', sql.NVarChar, 'outbound')
      .input('call_type', sql.NVarChar, isDryRun ? 'Dialer-DryRun' : 'Dialer')
      .input('assigned_to', sql.UniqueIdentifier, data.agentUserId)
      .input('lead_id', sql.UniqueIdentifier, contact.lead_id)
      .input('customer_id', sql.UniqueIdentifier, contact.customer_id)
      .input('status', sql.NVarChar, 'initiated')
      .input('notes', sql.NVarChar, isDryRun ? `Dry-run campaign job (attempt ${nextAttempt})` : `Campaign dial attempt ${nextAttempt}`)
      .input('initiated_at', sql.DateTime2, new Date())
      .query<{ id: string }>(`
        INSERT INTO calls (caller_number, customer_number, did_number, direction, call_type, assigned_to, lead_id, customer_id, status, notes, initiated_at)
        OUTPUT INSERTED.id
        VALUES (@caller_number, @customer_number, @did_number, @direction, @call_type, @assigned_to, @lead_id, @customer_id, @status, @notes, @initiated_at)
      `);
    const callId = callRes.recordset[0].id;

    let providerCalled = false;
    let dispatchResult: { success: boolean; callId?: string; message?: string };

    if (isDryRun) {
      // STRICT SAFETY: dryRun NEVER calls live ivrService
      dispatchResult = {
        success: true,
        callId: `dryrun_camp_${callId.slice(0, 8)}`,
        message: 'Dry-run campaign job executed cleanly without calling live provider',
      };
    } else {
      const dispatcherFn: DialDispatcher =
        options?.dispatcher ?? ((params) => ivrService.initiateClickToCall(params));
      providerCalled = true;
      dispatchResult = await dispatcherFn({
        agentExtension: agentExt,
        did: agentDid,
        customerPhone: contact.phone,
        customId: callId,
      });
    }

    if (!dispatchResult.success) {
      const finalContactStatus: 'Pending' | 'Failed' = nextAttempt >= campaign.max_attempts ? 'Failed' : 'Pending';
      await pool
        .request()
        .input('cid', sql.UniqueIdentifier, callId)
        .input('notes', sql.NVarChar, `Campaign job failed: ${dispatchResult.message || 'Unknown error'}`)
        .query("UPDATE calls SET status = 'failed', notes = @notes WHERE id = @cid");

      await pool
        .request()
        .input('id', sql.UniqueIdentifier, contact.id)
        .input('status', sql.NVarChar, finalContactStatus)
        .input('attempts', sql.Int, nextAttempt)
        .input('outcome', sql.NVarChar, String(dispatchResult.message || 'Dispatch failed').slice(0, 100))
        .query(`
          UPDATE campaign_contacts
          SET status = @status, attempts = @attempts, last_attempt_at = GETUTCDATE(), last_outcome = @outcome, updated_at = GETUTCDATE()
          WHERE id = @id
        `);

      return {
        processed: true,
        reason: dispatchResult.message,
        contactStatus: finalContactStatus,
        callId,
        dryRun: isDryRun,
        providerCalled,
      };
    }

    if (dispatchResult.callId) {
      await pool
        .request()
        .input('cid', sql.UniqueIdentifier, callId)
        .input('ivr_call_id', sql.NVarChar, dispatchResult.callId)
        .query('UPDATE calls SET ivr_call_id = @ivr_call_id WHERE id = @cid');
    }

    await pool
      .request()
      .input('id', sql.UniqueIdentifier, contact.id)
      .input('attempts', sql.Int, nextAttempt)
      .input('outcome', sql.NVarChar, isDryRun ? 'DryRunQueued' : 'Dialed')
      .query(`
        UPDATE campaign_contacts
        SET status = 'Completed', attempts = @attempts, last_attempt_at = GETUTCDATE(), last_outcome = @outcome, updated_at = GETUTCDATE()
        WHERE id = @id
      `);

    return {
      processed: true,
      contactStatus: 'Completed',
      callId,
      ivrCallId: dispatchResult.callId,
      dryRun: isDryRun,
      providerCalled,
    };
  } finally {
    activeCampaignContactLocks.delete(lockKey);
  }
}

export async function verifyCampaignQueueConnectivity(): Promise<{
  available: boolean;
  reason?: string;
}> {
  if (!campaignsQueue) {
    return { available: false, reason: 'BullMQ campaignsQueue is not initialized.' };
  }
  if (!isRedisReady()) {
    return { available: false, reason: `Redis (${env.REDIS_HOST}:${env.REDIS_PORT}) is not ready.` };
  }
  const cachePingOk = await pingRedis();
  if (!cachePingOk) {
    return { available: false, reason: 'Redis ping check failed.' };
  }
  try {
    const queueClient = (await campaignsQueue.client) as any;
    if (typeof queueClient?.ping === 'function') {
      const pong = await queueClient.ping();
      if (pong !== 'PONG') {
        return { available: false, reason: 'BullMQ Redis client did not return PONG.' };
      }
    }
    return { available: true };
  } catch (err: any) {
    return { available: false, reason: err?.message || 'BullMQ Redis client unreachable.' };
  }
}

export async function enqueueCampaignDialJob(
  data: CampaignDialJobData
): Promise<{ queued: boolean; jobId: string; mode: 'bullmq' | 'redis-unavailable'; workerAttached: boolean; reason?: string }> {
  const jobId = `camp_${data.campaignId}_contact_${data.contactId}_att_${data.attempt}`;
  const workerAttached = Boolean(campaignWorker && !campaignWorker.closing);

  if (!campaignsQueue || !isCampaignQueueAvailable()) {
    return {
      queued: false,
      jobId,
      mode: 'redis-unavailable',
      workerAttached,
      reason: `Redis (${env.REDIS_HOST}:${env.REDIS_PORT}) is unreachable; job was not queued.`,
    };
  }

  try {
    const queueClient = (await campaignsQueue.client) as any;
    if (typeof queueClient?.ping === 'function') {
      const pong = await queueClient.ping();
      if (pong !== 'PONG') {
        return {
          queued: false,
          jobId,
          mode: 'redis-unavailable',
          workerAttached,
          reason: 'Redis queue ping check failed; job was not queued.',
        };
      }
    }

    const job = await campaignsQueue.add('dial-contact', data, {
      jobId,
      attempts: 1, // Retries are controlled explicitly via campaign_contacts.attempts < max_attempts
      removeOnComplete: 50,
      removeOnFail: 100,
    });

    if (!job?.id) {
      return {
        queued: false,
        jobId,
        mode: 'redis-unavailable',
        workerAttached,
        reason: 'BullMQ did not acknowledge queued job ID.',
      };
    }

    return { queued: true, jobId: String(job.id), mode: 'bullmq', workerAttached };
  } catch (err: any) {
    return {
      queued: false,
      jobId,
      mode: 'redis-unavailable',
      workerAttached,
      reason: err?.message || 'Failed to enqueue job in Redis/BullMQ.',
    };
  }
}

function attachDelayedReadyListener(): void {
  if (readyListenerAttached || env.NODE_ENV === 'test' || isWorkerShuttingDown) {
    return;
  }
  const redis = getRedis();
  if (redis.status === 'end') {
    return;
  }
  redisReadyHandlerRef = () => {
    if (!isWorkerShuttingDown && !campaignWorker && !workerInitPromise) {
      logger.info('Redis became ready; attaching BullMQ campaigns worker');
      void initializeCampaignWorker({ timeoutMs: 3000 });
    }
  };
  redis.on('ready', redisReadyHandlerRef);
  readyListenerAttached = true;
}

export async function initializeCampaignWorker(options?: {
  timeoutMs?: number;
  connectionOverrides?: Partial<ConnectionOptions>;
  processor?: (job: Job<CampaignDialJobData>) => Promise<CampaignJobExecutionResult>;
  workerFactory?: (
    name: string,
    processor: (job: Job<CampaignDialJobData>) => Promise<CampaignJobExecutionResult>,
    opts: any
  ) => Worker<CampaignDialJobData>;
}): Promise<Worker<CampaignDialJobData> | null> {
  isWorkerShuttingDown = false;

  if (campaignWorker && !campaignWorker.closing) {
    return campaignWorker;
  }
  if (workerInitPromise) {
    return workerInitPromise;
  }

  workerInitPromise = (async () => {
    try {
      // Ensure queues exist before binding worker
      initializeQueues(options?.connectionOverrides);

      if (!options?.connectionOverrides) {
        attachDelayedReadyListener();
        const ready = await waitForRedisReady(options?.timeoutMs ?? 3000);
        if (!ready) {
          logger.warn('BullMQ campaigns worker deferred: Redis is not ready yet', {
            host: env.REDIS_HOST,
            port: env.REDIS_PORT,
          });
          return null;
        }
      }

      if (campaignWorker && !campaignWorker.closing) {
        return campaignWorker;
      }

      const workerConn = buildBullMqConnectionOptions(options?.connectionOverrides);
      const handler = options?.processor ?? ((job: Job<CampaignDialJobData>) => processCampaignDialJob(job.data));
      const createWorker =
        options?.workerFactory ??
        ((name, proc, opts) => new Worker<CampaignDialJobData>(name, proc, opts));
      const worker = createWorker('campaigns', handler, {
        connection: workerConn,
        concurrency: 2,
      });

      worker.on('ready', () => {
        logger.info('✅ BullMQ campaigns worker ready', {
          host: (workerConn as any).host ?? env.REDIS_HOST,
          port: (workerConn as any).port ?? env.REDIS_PORT,
        });
      });

      worker.on('failed', (job, err) => {
        logger.warn('BullMQ campaign job failed', { jobId: job?.id, error: err.message });
      });

      worker.on('error', (err) => {
        logger.warn('BullMQ campaigns worker error', { error: err.message });
      });

      worker.on('closed', () => {
        if (campaignWorker === worker) {
          campaignWorker = null;
        }
      });

      await worker.waitUntilReady();

      if (isWorkerShuttingDown) {
        await worker.close().catch(() => undefined);
        return null;
      }

      campaignWorker = worker;
      return worker;
    } catch (error) {
      logger.warn('Failed to start BullMQ campaigns worker; Express remains operational', {
        error: (error as Error).message,
      });
      return null;
    } finally {
      workerInitPromise = null;
    }
  })();

  return workerInitPromise;
}

export function getCampaignWorkerStatus(): { initialized: boolean; running: boolean } {
  return {
    initialized: Boolean(campaignWorker),
    running: Boolean(campaignWorker && !campaignWorker.closing),
  };
}

export async function closeCampaignWorker(): Promise<void> {
  isWorkerShuttingDown = true;

  if (readyListenerAttached && redisReadyHandlerRef) {
    try {
      getRedis().off('ready', redisReadyHandlerRef);
    } catch {}
    readyListenerAttached = false;
    redisReadyHandlerRef = null;
  }

  if (workerInitPromise) {
    await workerInitPromise.catch(() => null);
  }

  if (campaignWorker) {
    const w = campaignWorker;
    campaignWorker = null;
    try {
      await w.close();
      logger.info('BullMQ campaigns worker closed gracefully');
    } catch (err: any) {
      logger.warn('Error closing BullMQ campaigns worker', { error: err?.message });
    }
  }
}
