import { Prisma, PrismaClient } from '@prisma/client';
import type { Logger } from 'pino';
import type { AppConfig } from '../config/env.js';
import { isInsideSystemLogger } from '../observability/types.js';

const continuationFields = [
  ['ExactAnswer', 'continuations'],
  ['Conversation', 'pendingQuestion'],
  ['ConversationJob', 'continuationDelivery'],
] as const;

export function createPrismaClient(config?: AppConfig, logger?: Logger): PrismaClient {
  const dmmf = Prisma.dmmf as typeof Prisma.dmmf | undefined;
  const models = dmmf?.datamodel.models ?? [];
  const missingFields = continuationFields.filter(
    ([model, field]) =>
      !models.find((item) => item.name === model)?.fields.some((item) => item.name === field),
  );
  if (missingFields.length) {
    throw new Error(
      `The generated Prisma Client is missing ${missingFields.map((field) => field.join('.')).join(', ')}. Run npm run prisma:generate from this release in the application's Node.js environment, then restart it.`,
    );
  }

  let datasourceUrl = config?.databaseUrl;
  if (config?.nodeEnv === 'production') {
    const url = new URL(config.databaseUrl);
    if (!url.searchParams.has('connection_limit')) url.searchParams.set('connection_limit', '2');
    datasourceUrl = url.toString();
  }

  const prisma = new PrismaClient({
    ...(datasourceUrl ? { datasourceUrl } : {}),
    log: [
      { emit: 'event', level: 'query' },
      { emit: 'event', level: 'info' },
      { emit: 'event', level: 'warn' },
      { emit: 'event', level: 'error' },
    ],
  });

  if (logger && typeof (prisma as unknown as { $on: unknown }).$on === 'function') {
    (prisma as unknown as { $on: (event: string, cb: (e: Prisma.QueryEvent) => void) => void }).$on(
      'query',
      (e: Prisma.QueryEvent) => {
        const isSystemLog = isInsideSystemLogger() || /systemlog/i.test(e.query);
        logger.trace(
          {
            category: 'DATABASE',
            query: e.query,
            params: e.params,
            durationMs: e.duration,
            target: e.target,
            _fromSystemLogger: isSystemLog,
          },
          `db query executed (${e.duration}ms)`,
        );
      },
    );

    (prisma as unknown as { $on: (event: string, cb: (e: Prisma.LogEvent) => void) => void }).$on(
      'error',
      (e: Prisma.LogEvent) => {
        const isSystemLog = isInsideSystemLogger() || /\bprisma\.systemLog\./i.test(e.message);
        logger.error(
          {
            category: 'DATABASE',
            target: e.target,
            _fromSystemLogger: isSystemLog,
          },
          e.message,
        );
      },
    );

    (prisma as unknown as { $on: (event: string, cb: (e: Prisma.LogEvent) => void) => void }).$on(
      'warn',
      (e: Prisma.LogEvent) => {
        const isSystemLog = isInsideSystemLogger() || /systemlog/i.test(e.message);
        logger.warn(
          {
            category: 'DATABASE',
            target: e.target,
            message: e.message,
            _fromSystemLogger: isSystemLog,
          },
          'database warning',
        );
      },
    );

    (prisma as unknown as { $on: (event: string, cb: (e: Prisma.LogEvent) => void) => void }).$on(
      'info',
      (e: Prisma.LogEvent) => {
        const isSystemLog = isInsideSystemLogger() || /systemlog/i.test(e.message);
        logger.info(
          {
            category: 'DATABASE',
            target: e.target,
            message: e.message,
            _fromSystemLogger: isSystemLog,
          },
          'database info',
        );
      },
    );
  }

  return prisma;
}

export async function databaseHealthy(prisma: PrismaClient): Promise<boolean> {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return true;
  } catch {
    return false;
  }
}
