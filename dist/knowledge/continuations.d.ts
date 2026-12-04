import { z } from 'zod';
export declare const continuationsSchema: z.ZodObject<{
    clarification: z.ZodOptional<z.ZodString>;
    recovery: z.ZodOptional<z.ZodString>;
    options: z.ZodArray<z.ZodObject<{
        meaning: z.ZodString;
        targetId: z.ZodUUID;
    }, z.core.$strict>>;
}, z.core.$strict>;
export type Continuations = z.infer<typeof continuationsSchema>;
export declare const pendingQuestionSchema: z.ZodObject<{
    clarification: z.ZodOptional<z.ZodString>;
    recovery: z.ZodOptional<z.ZodString>;
    options: z.ZodArray<z.ZodObject<{
        meaning: z.ZodString;
        targetId: z.ZodUUID;
    }, z.core.$strict>>;
    question: z.ZodString;
}, z.core.$strict>;
export type PendingQuestion = z.infer<typeof pendingQuestionSchema>;
export declare const continuationDeliverySchema: z.ZodObject<{
    answer: z.ZodString;
    next: z.ZodNullable<z.ZodObject<{
        clarification: z.ZodOptional<z.ZodString>;
        recovery: z.ZodOptional<z.ZodString>;
        options: z.ZodArray<z.ZodObject<{
            meaning: z.ZodString;
            targetId: z.ZodUUID;
        }, z.core.$strict>>;
        question: z.ZodString;
    }, z.core.$strict>>;
    messages: z.ZodOptional<z.ZodArray<z.ZodString>>;
    verbatim: z.ZodBoolean;
    isCopyPaste: z.ZodBoolean;
}, z.core.$strict>;
export declare function storedMessages(answer: {
    messages?: unknown;
    content: string;
}): string[];
export declare function pendingQuestionFor(answer: {
    content: string;
    continuations?: unknown;
}): PendingQuestion | null;
