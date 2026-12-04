import type { PrismaClient } from '@prisma/client';
import type { Logger } from 'pino';
import type { ReplyDecisionModel } from '../ai/reply-decision.js';
import { type PendingQuestion } from '../knowledge/continuations.js';
export declare class QuestionContinuation {
    private readonly db;
    private readonly model;
    private readonly logger;
    constructor(db: PrismaClient, model: Pick<ReplyDecisionModel, 'decide'>, logger: Logger);
    resolve(pending: PendingQuestion, reply: string, businessAccountId: string): Promise<{
        answer: string;
        next: {
            clarification: string;
            recovery: string;
            options: {
                meaning: string;
                targetId: string;
            }[];
            question: string;
        } | null;
        reason: string;
    } | null>;
}
