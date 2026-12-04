import type { AppConfig } from '../config/env.js';
export interface ReplyDecisionInput {
    question: string;
    meanings: string[];
    reply: string;
}
export declare function parseReplyDecision(response: unknown, meanings: string[], expectedModel: string): {
    readonly kind: "ambiguous";
    readonly option: null;
} | {
    readonly kind: "match";
    readonly option: number;
} | {
    kind: "new_topic" | "ambiguous" | "unrelated";
    option: null;
};
export declare class ReplyDecisionModel {
    private readonly config;
    private readonly client;
    constructor(config: Pick<AppConfig['openai'], 'apiKey' | 'baseUrl' | 'timeoutMs' | 'replyDecisionModel'>);
    decide({ question, meanings, reply }: ReplyDecisionInput): Promise<{
        readonly kind: "ambiguous";
        readonly option: null;
    } | {
        readonly kind: "match";
        readonly option: number;
    } | {
        kind: "new_topic" | "ambiguous" | "unrelated";
        option: null;
    }>;
}
