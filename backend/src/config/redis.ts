import Redis from 'ioredis';
import { env } from './environment';
import { logger } from '../utils/logger';

let redisClient: Redis | null = null;
let hasLoggedOutage = false;

function createRedisClient(): Redis {
  const isTestEnv = env.NODE_ENV === 'test';
  const redisOptions: Redis['options'] = {
    host: env.REDIS_HOST,
    port: env.REDIS_PORT,
    password: env.REDIS_PASSWORD || undefined,
    connectTimeout: 5000,
    enableOfflineQueue: false,
    retryStrategy: (times: number) => {
      if (isTestEnv) {
        return null;
      }
      if (times <= 3) {
        const delay = Math.min(times * 200, 2000);
        logger.warn(`Redis retry attempt ${times}, waiting ${delay}ms`);
        return delay;
      }
      if (!hasLoggedOutage) {
        hasLoggedOutage = true;
        logger.error('Redis currently unreachable; continuing background reconnect attempts every 15s');
      }
      return 15000;
    },
    reconnectOnError: (err: Error) => {
      logger.debug('Redis reconnecting on error', { error: err.message });
      return true;
    },
    lazyConnect: isTestEnv,
    enableReadyCheck: true,
    maxRetriesPerRequest: 3,
  };

  const client = new Redis(redisOptions);

  client.on('connect', () => {
    logger.info('✅ Redis connected successfully', {
      host: env.REDIS_HOST,
      port: env.REDIS_PORT,
    });
  });

  client.on('ready', () => {
    hasLoggedOutage = false;
    logger.info('Redis client ready');
  });

  client.on('error', (err: Error) => {
    if (!hasLoggedOutage) {
      logger.error('Redis client error', { error: err.message });
    } else {
      logger.debug('Redis client error while offline', { error: err.message });
    }
  });

  client.on('close', () => {
    if (!hasLoggedOutage) {
      logger.warn('Redis connection closed');
    } else {
      logger.debug('Redis connection closed while offline');
    }
  });

  client.on('reconnecting', () => {
    logger.debug('Redis reconnecting...');
  });

  client.on('end', () => {
    logger.warn('Redis connection ended');
  });

  return client;
}

export function getRedis(): Redis {
  if (!redisClient) {
    redisClient = createRedisClient();
  }
  return redisClient;
}

export function isRedisReady(): boolean {
  return Boolean(redisClient && redisClient.status === 'ready');
}

export async function waitForRedisReady(timeoutMs = 3000): Promise<boolean> {
  const client = getRedis();
  if (client.status === 'ready') {
    return true;
  }
  if (client.status === 'end') {
    return false;
  }

  return new Promise<boolean>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      finish(false);
    }, timeoutMs);

    const onReady = () => finish(true);
    const onEnd = () => finish(false);

    const finish = (ready: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      client.off('ready', onReady);
      client.off('end', onEnd);
      resolve(ready);
    };

    client.once('ready', onReady);
    client.once('end', onEnd);

    if (client.status === 'wait') {
      client.connect().catch(() => {
        finish(false);
      });
    }
  });
}

export async function pingRedis(): Promise<boolean> {
  if (!isRedisReady()) {
    return false;
  }
  try {
    const res = await getRedis().ping();
    return res === 'PONG';
  } catch {
    return false;
  }
}

export async function initializeRedis(timeoutMs = 3000): Promise<boolean> {
  try {
    const ready = await waitForRedisReady(timeoutMs);
    if (!ready) {
      logger.warn('Redis not ready at startup; continuing without active Redis cache/queue', {
        host: env.REDIS_HOST,
        port: env.REDIS_PORT,
      });
      return false;
    }
    const pong = await getRedis().ping();
    logger.info('Redis ping successful', { pong, host: env.REDIS_HOST, port: env.REDIS_PORT });
    return pong === 'PONG';
  } catch (error) {
    const err = error as Error;
    logger.warn('Failed to initialize Redis; Express will stay operational without Redis', { error: err.message });
    return false;
  }
}

export async function closeRedis(): Promise<void> {
  if (redisClient) {
    const client = redisClient;
    redisClient = null;
    try {
      await client.quit();
      logger.info('Redis connection closed gracefully');
    } catch (error) {
      const err = error as Error;
      logger.warn('Error during Redis quit, forcing disconnect', { error: err.message });
      client.disconnect();
    }
  }
}
