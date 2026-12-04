import { z } from 'zod';

export const continuationsSchema = z.strictObject({
  clarification: z.string().trim().min(1).max(4096),
  recovery: z.string().trim().min(1).max(4096),
  options: z
    .array(
      z.strictObject({
        meaning: z.string().trim().min(1).max(1000),
        targetId: z.uuid(),
      }),
    )
    .min(1)
    .max(50),
});

export type Continuations = z.infer<typeof continuationsSchema>;
export const pendingQuestionSchema = continuationsSchema.extend({ question: z.string().min(1) });
export type PendingQuestion = z.infer<typeof pendingQuestionSchema>;

// Keep a chosen response stable across transport retries, including a partial multi-part send.
export const continuationDeliverySchema = z.strictObject({
  answer: z.string().min(1),
  next: pendingQuestionSchema.nullable(),
  verbatim: z.boolean(),
  isCopyPaste: z.boolean(),
});

export function pendingQuestionFor(answer: {
  content: string;
  continuations?: unknown;
}): PendingQuestion | null {
  return answer.continuations
    ? { question: answer.content, ...continuationsSchema.parse(answer.continuations) }
    : null;
}
