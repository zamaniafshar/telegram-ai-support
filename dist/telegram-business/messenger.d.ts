import type { PendingQuestion } from '../knowledge/continuations.js';
import { Prisma, type PrismaClient } from '@prisma/client';
import type { Logger } from 'pino';
import type { TelegramApi } from './client.js';
type DeliveryRecorded = (tx: Prisma.TransactionClient) => Promise<void>;
export interface SendAiAnswerOptions {
    onDeliveryRecorded?: DeliveryRecorded | undefined;
    messages?: string[];
    incomingMessageIds?: string[];
    isCopyPaste?: boolean;
    verbatim?: boolean;
    nextQuestion?: PendingQuestion | null;
}
export declare class BusinessMessenger {
    #private;
    private readonly prisma;
    private readonly telegram;
    private readonly logger;
    constructor(prisma: PrismaClient, telegram: TelegramApi, logger: Logger);
    sendAiAnswer(conversationId: string, text: string, sourceMessageId: string, options?: SendAiAnswerOptions): Promise<void>;
    whileTyping<T>(conversationId: string, operation: () => Promise<T>): Promise<T>;
    sendHandoffAcknowledgement(conversationId: string, text: string, sourceMessageId: string): Promise<void>;
}
export {};
