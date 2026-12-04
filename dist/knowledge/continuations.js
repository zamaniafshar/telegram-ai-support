import { z } from 'zod';
export const continuationsSchema = z.strictObject({
    clarification: z.string().max(4096).optional(),
    recovery: z.string().max(4096).optional(),
    options: z
        .array(z.strictObject({
        meaning: z.string().trim().min(1).max(1000),
        targetId: z.uuid(),
    }))
        .min(1)
        .max(50),
});
export const pendingQuestionSchema = continuationsSchema.extend({ question: z.string().min(1) });
// Keep a chosen response stable across transport retries, including a partial multi-part send.
export const continuationDeliverySchema = z.strictObject({
    answer: z.string().min(1),
    next: pendingQuestionSchema.nullable(),
    messages: z.array(z.string()).optional(),
    verbatim: z.boolean(),
    isCopyPaste: z.boolean(),
});
export function storedMessages(answer) {
    return z.array(z.string()).parse(answer.messages ?? [answer.content]);
}
export function pendingQuestionFor(answer) {
    return answer.continuations
        ? { question: answer.content, ...continuationsSchema.parse(answer.continuations) }
        : null;
}
//# sourceMappingURL=continuations.js.map