import { Queue, ConnectionOptions } from 'bullmq';
import { env } from '../config/environment';
import { isRedisReady } from '../config/redis';
import { logger } from '../utils/logger';

export function buildBullMqConnectionOptions(overrides?: Partial<ConnectionOptions>): ConnectionOptions {
  const isTestEnv = env.NODE_ENV === 'test';
  return {
    host: env.REDIS_HOST,
    port: env.REDIS_PORT,
    password: env.REDIS_PASSWORD || undefined,
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    retryStrategy: (times: number) => {
      if (isTestEnv && times > 2) return null;
      return times <= 3 ? Math.min(times * 500, 2000) : 15000;
    },
    lazyConnect: true,
    ...(overrides || {}),
  };
}

export let remindersQueue: Queue | null = null;
export let campaignsQueue: Queue | null = null;
export let notificationsQueue: Queue | null = null;
let queuesInitialized = false;

export function initializeQueues(connectionOverrides?: Partial<ConnectionOptions>): void {
  if (queuesInitialized && remindersQueue && campaignsQueue && notificationsQueue) {
    return;
  }

  try {
    const conn = buildBullMqConnectionOptions(connectionOverrides);
    remindersQueue = new Queue('reminders', { connection: conn });
    campaignsQueue = new Queue('campaigns', { connection: conn });
    notificationsQueue = new Queue('notifications', { connection: conn });

    remindersQueue.on('error', (err) => logger.debug('remindersQueue Redis error', { error: err.message }));
    campaignsQueue.on('error', (err) => logger.debug('campaignsQueue Redis error', { error: err.message }));
    notificationsQueue.on('error', (err) => logger.debug('notificationsQueue Redis error', { error: err.message }));

    queuesInitialized = true;
    logger.info('BullMQ queues initialized');
  } catch (error) {
    logger.warn('Failed to initialize BullMQ queues', { error: (error as Error).message });
  }
}

export function isQueuesInitialized(): boolean {
  return queuesInitialized && Boolean(campaignsQueue);
}

export function isCampaignQueueAvailable(): boolean {
  return Boolean(campaignsQueue && isRedisReady());
}

export async function closeQueues(): Promise<void> {
  const queues = [remindersQueue, campaignsQueue, notificationsQueue];
  remindersQueue = null;
  campaignsQueue = null;
  notificationsQueue = null;
  queuesInitialized = false;

  await Promise.allSettled(
    queues
      .filter((q): q is Queue => Boolean(q))
      .map((q) => q.close().catch(() => undefined))
  );
}
