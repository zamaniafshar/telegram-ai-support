import { Prisma, PrismaClient } from '@prisma/client';
import { isInsideSystemLogger } from '../observability/types.js';
const continuationFields = [
    ['ExactAnswer', 'continuations'],
    ['Conversation', 'pendingQuestion'],
    ['ConversationJob', 'continuationDelivery'],
];
export function createPrismaClient(config, logger) {
    const dmmf = Prisma.dmmf;
    const models = dmmf?.datamodel.models ?? [];
    const missingFields = continuationFields.filter(([model, field]) => !models.find((item) => item.name === model)?.fields.some((item) => item.name === field));
    if (missingFields.length) {
        throw new Error(`The generated Prisma Client is missing ${missingFields.map((field) => field.join('.')).join(', ')}. Run npm run prisma:generate from this release in the application's Node.js environment, then restart it.`);
    }
    let datasourceUrl = config?.databaseUrl;
    if (config?.nodeEnv === 'production') {
        const url = new URL(config.databaseUrl);
        if (!url.searchParams.has('connection_limit'))
            url.searchParams.set('connection_limit', '2');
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
    if (logger && typeof prisma.$on === 'function') {
        prisma.$on('query', (e) => {
            const isSystemLog = isInsideSystemLogger() || /systemlog/i.test(e.query);
            logger.trace({
                category: 'DATABASE',
                query: e.query,
                params: e.params,
                durationMs: e.duration,
                target: e.target,
                _fromSystemLogger: isSystemLog,
            }, `db query executed (${e.duration}ms)`);
        });
        prisma.$on('error', (e) => {
            const isSystemLog = isInsideSystemLogger() || /\bprisma\.systemLog\./i.test(e.message);
            logger.error({
                category: 'DATABASE',
                target: e.target,
                _fromSystemLogger: isSystemLog,
            }, e.message);
        });
        prisma.$on('warn', (e) => {
            const isSystemLog = isInsideSystemLogger() || /systemlog/i.test(e.message);
            logger.warn({
                category: 'DATABASE',
                target: e.target,
                message: e.message,
                _fromSystemLogger: isSystemLog,
            }, 'database warning');
        });
        prisma.$on('info', (e) => {
            const isSystemLog = isInsideSystemLogger() || /systemlog/i.test(e.message);
            logger.info({
                category: 'DATABASE',
                target: e.target,
                message: e.message,
                _fromSystemLogger: isSystemLog,
            }, 'database info');
        });
    }
    return prisma;
}
export async function databaseHealthy(prisma) {
    try {
        await prisma.$queryRaw `SELECT 1`;
        return true;
    }
    catch {
        return false;
    }
}
//# sourceMappingURL=prisma.js.map