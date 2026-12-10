import Redis from "ioredis";

export interface RedisContext {
  client: Redis;
  pubClient: Redis;
  subClient: Redis;
  checkHealth: () => Promise<boolean>;
  close: () => Promise<void>;
}

export function createRedisContext(redisUrl: string): RedisContext {
  const client = new Redis(redisUrl, {
    maxRetriesPerRequest: 3,
    enableReadyCheck: true,
    lazyConnect: false,
    ...(redisUrl.startsWith("rediss://") ? { tls: {} } : {}),
  });

  const pubClient = client.duplicate();
  const subClient = client.duplicate();

  return {
    client,
    pubClient,
    subClient,
    async checkHealth() {
      const pong = await client.ping();
      return pong === "PONG";
    },
    async close() {
      await Promise.allSettled([client.quit(), pubClient.quit(), subClient.quit()]);
    },
  };
}
