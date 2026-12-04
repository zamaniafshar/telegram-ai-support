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
        answer: string | undefined;
        next: {
            options: {
                meaning: string;
                targetId: string;
            }[];
            question: string;
            clarification?: string | undefined;
            recovery?: string | undefined;
        };
        reason: string;
        messages?: never;
    } | {
        messages: string[];
        answer: string;
        next: {
            options: {
                meaning: string;
                targetId: string;
            }[];
            question: string;
            clarification?: string | undefined;
            recovery?: string | undefined;
        } | null;
        reason: string;
    } | null>;
}
