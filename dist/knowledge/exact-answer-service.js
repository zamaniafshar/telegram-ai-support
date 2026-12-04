import { continuationsSchema, storedMessages, pendingQuestionFor, } from './continuations.js';
import { ValidationError } from '../utils/errors.js';
import { Prisma } from '@prisma/client';
import { deterministicUuid, newId } from '../utils/ids.js';
export class ExactAnswerService {
    prisma;
    embeddings;
    vectors;
    logger;
    constructor(prisma, embeddings, vectors, logger) {
        this.prisma = prisma;
        this.embeddings = embeddings;
        this.vectors = vectors;
        this.logger = logger;
    }
    async match(input) {
        const started = Date.now();
        this.logger?.trace({
            category: 'RETRIEVAL',
            businessAccountId: input.businessAccountId,
            threshold: input.threshold,
        }, 'matching exact answer candidates in vector store');
        const candidates = await this.vectors.searchExactQuestions({
            vector: input.vector,
            businessAccountId: input.businessAccountId,
            threshold: input.threshold,
            limit: 1,
        });
        const topCandidate = candidates[0];
        if (!topCandidate) {
            this.logger?.trace({
                category: 'RETRIEVAL',
                businessAccountId: input.businessAccountId,
                latencyMs: Date.now() - started,
            }, 'exact answer match: no candidates reached threshold');
            return null;
        }
        if (topCandidate.score < input.threshold) {
            return null;
        }
        const answer = await this.prisma.exactAnswer.findFirst({
            where: {
                id: topCandidate.exactAnswerId,
                businessAccountId: input.businessAccountId,
                isActive: true,
            },
            select: { id: true, content: true, messages: true, continuations: true },
        });
        if (!answer) {
            this.logger?.warn({
                exactAnswerId: topCandidate.exactAnswerId,
                businessAccountId: input.businessAccountId,
            }, 'exact match candidate points to missing or inactive answer in database');
            return null;
        }
        const question = await this.prisma.exactQuestion.findFirst({
            where: {
                id: topCandidate.exactQuestionId,
                exactAnswerId: answer.id,
                isActive: true,
            },
            select: { id: true, questionText: true },
        });
        if (!question) {
            this.logger?.warn({
                exactQuestionId: topCandidate.exactQuestionId,
                exactAnswerId: answer.id,
            }, 'exact match candidate points to missing or inactive question in database');
            return null;
        }
        this.logger?.info({
            exactAnswerId: answer.id,
            exactQuestionId: question.id,
            score: topCandidate.score,
            questionText: question.questionText,
            latencyMs: Date.now() - started,
        }, 'exact answer matched with high confidence');
        return {
            pendingQuestion: pendingQuestionFor(answer),
            exactAnswerId: answer.id,
            exactQuestionId: question.id,
            questionText: question.questionText,
            content: answer.content,
            messages: storedMessages(answer),
            score: topCandidate.score,
        };
    }
    async create(input) {
        await this.#validateContinuationTargets(input.businessAccountId, input.continuations);
        const cleanQuestions = input.questions.map((q) => q.trim()).filter((q) => q.length > 0);
        const answerId = newId();
        const questionRecords = cleanQuestions.map((questionText) => {
            const questionId = newId();
            return {
                id: questionId,
                questionText,
                qdrantPointId: deterministicUuid(`exact:${answerId}:${questionId}`),
                isActive: input.isActive ?? true,
            };
        });
        let vectorPoints = [];
        if (questionRecords.length > 0) {
            const embeddings = await this.embeddings.embed(questionRecords.map((q) => q.questionText));
            vectorPoints = questionRecords.map((q, index) => ({
                id: q.qdrantPointId,
                vector: embeddings[index] ?? [],
                payload: {
                    businessAccountId: input.businessAccountId,
                    exactAnswerId: answerId,
                    exactQuestionId: q.id,
                    questionText: q.questionText,
                    isActive: q.isActive,
                },
            }));
        }
        const created = await this.prisma.$transaction(async (tx) => {
            const answer = await tx.exactAnswer.create({
                data: {
                    id: answerId,
                    businessAccountId: input.businessAccountId,
                    name: input.name,
                    content: input.messages.join('\n\n'),
                    messages: input.messages,
                    ...(input.continuations ? { continuations: input.continuations } : {}),
                    isActive: input.isActive ?? true,
                    createdByAdminId: input.adminId ?? null,
                    updatedByAdminId: input.adminId ?? null,
                    questions: {
                        create: questionRecords.map((q) => ({
                            id: q.id,
                            questionText: q.questionText,
                            qdrantPointId: q.qdrantPointId,
                            isActive: q.isActive,
                        })),
                    },
                },
                include: { questions: true },
            });
            return answer;
        });
        if (vectorPoints.length > 0) {
            await this.vectors.upsertExactQuestions(vectorPoints);
        }
        return created;
    }
    async update(id, businessAccountId, input) {
        const existing = await this.prisma.exactAnswer.findFirstOrThrow({
            where: { id, businessAccountId },
            include: { questions: true },
        });
        await this.#validateContinuationTargets(businessAccountId, input.continuations, existing.continuations);
        const changes = {
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.messages !== undefined
                ? { content: input.messages.join('\n\n'), messages: input.messages }
                : {}),
            ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
            ...(input.adminId !== undefined ? { updatedByAdminId: input.adminId } : {}),
            ...(input.continuations !== undefined
                ? { continuations: input.continuations ?? Prisma.DbNull }
                : {}),
        };
        if (input.questions !== undefined) {
            const cleanQuestions = input.questions.map((q) => q.trim()).filter((q) => q.length > 0);
            // Remove existing question points from Qdrant
            const existingPointIds = existing.questions.map((q) => q.qdrantPointId);
            if (existingPointIds.length > 0) {
                await this.vectors.removeExactQuestions(existingPointIds);
            }
            const newQuestionRecords = cleanQuestions.map((questionText) => {
                const questionId = newId();
                return {
                    id: questionId,
                    questionText,
                    qdrantPointId: deterministicUuid(`exact:${id}:${questionId}`),
                    isActive: input.isActive ?? existing.isActive,
                };
            });
            let vectorPoints = [];
            if (newQuestionRecords.length > 0) {
                const embeddings = await this.embeddings.embed(newQuestionRecords.map((q) => q.questionText));
                vectorPoints = newQuestionRecords.map((q, index) => ({
                    id: q.qdrantPointId,
                    vector: embeddings[index] ?? [],
                    payload: {
                        businessAccountId,
                        exactAnswerId: id,
                        exactQuestionId: q.id,
                        questionText: q.questionText,
                        isActive: q.isActive,
                    },
                }));
            }
            const updated = await this.prisma.$transaction(async (tx) => {
                await tx.exactQuestion.deleteMany({ where: { exactAnswerId: id } });
                return tx.exactAnswer.update({
                    where: { id },
                    data: {
                        ...changes,
                        questions: {
                            create: newQuestionRecords.map((q) => ({
                                id: q.id,
                                questionText: q.questionText,
                                qdrantPointId: q.qdrantPointId,
                                isActive: q.isActive,
                            })),
                        },
                    },
                    include: { questions: true },
                });
            });
            if (vectorPoints.length > 0) {
                await this.vectors.upsertExactQuestions(vectorPoints);
            }
            return updated;
        }
        // Only updating attributes without changing questions
        const updated = await this.prisma.exactAnswer.update({
            where: { id },
            data: changes,
            include: { questions: true },
        });
        // If isActive changed, update question vector payload
        if (input.isActive !== undefined && input.isActive !== existing.isActive) {
            await this.prisma.exactQuestion.updateMany({
                where: { exactAnswerId: id },
                data: { isActive: input.isActive },
            });
            const embeddings = await this.embeddings.embed(existing.questions.map((q) => q.questionText));
            const points = existing.questions.map((q, index) => ({
                id: q.qdrantPointId,
                vector: embeddings[index] ?? [],
                payload: {
                    businessAccountId,
                    exactAnswerId: id,
                    exactQuestionId: q.id,
                    questionText: q.questionText,
                    isActive: input.isActive ?? true,
                },
            }));
            await this.vectors.upsertExactQuestions(points);
        }
        return updated;
    }
    async setContinuations(id, businessAccountId, configuration, adminId) {
        await this.update(id, businessAccountId, { continuations: configuration, adminId });
    }
    async #validateContinuationTargets(businessAccountId, configuration, saved) {
        if (!configuration)
            return;
        const savedOptions = continuationsSchema.safeParse(saved).data?.options ?? [];
        const changedOptions = configuration.options.filter(({ meaning, targetId }) => !savedOptions.some((option) => option.meaning === meaning && option.targetId === targetId));
        const targetIds = [...new Set(changedOptions.map((option) => option.targetId))];
        if (!targetIds.length)
            return;
        const activeTargets = await this.prisma.exactAnswer.count({
            where: { id: { in: targetIds }, businessAccountId, isActive: true },
        });
        if (activeTargets !== targetIds.length)
            throw new ValidationError('پاسخ مقصد باید از پاسخ‌های فعال همین کسب‌وکار باشد.');
    }
    async delete(id, businessAccountId) {
        const existing = await this.prisma.exactAnswer.findFirstOrThrow({
            where: { id, businessAccountId },
            include: { questions: true },
        });
        const pointIds = existing.questions.map((q) => q.qdrantPointId);
        if (pointIds.length > 0) {
            await this.vectors.removeExactQuestions(pointIds);
        }
        await this.prisma.exactAnswer.delete({ where: { id } });
    }
    async reindex(businessAccountId) {
        const answers = await this.prisma.exactAnswer.findMany({
            where: {
                ...(businessAccountId ? { businessAccountId } : {}),
                isActive: true,
            },
            include: {
                questions: { where: { isActive: true } },
            },
        });
        const allQuestions = answers.flatMap((answer) => answer.questions.map((q) => ({
            ...q,
            businessAccountId: answer.businessAccountId,
        })));
        if (allQuestions.length === 0)
            return 0;
        const texts = allQuestions.map((q) => q.questionText);
        const embeddings = await this.embeddings.embed(texts);
        const points = allQuestions.map((q, index) => ({
            id: q.qdrantPointId,
            vector: embeddings[index] ?? [],
            payload: {
                businessAccountId: q.businessAccountId,
                exactAnswerId: q.exactAnswerId,
                exactQuestionId: q.id,
                questionText: q.questionText,
                isActive: q.isActive,
            },
        }));
        await this.vectors.upsertExactQuestions(points);
        return points.length;
    }
    async list(businessAccountId, query) {
        return this.prisma.exactAnswer.findMany({
            where: {
                businessAccountId,
                ...(query
                    ? {
                        OR: [
                            { name: { contains: query } },
                            { content: { contains: query } },
                            { questions: { some: { questionText: { contains: query } } } },
                        ],
                    }
                    : {}),
            },
            include: {
                questions: {
                    select: { id: true, questionText: true, isActive: true },
                },
            },
            orderBy: { updatedAt: 'desc' },
        });
    }
    async get(id, businessAccountId) {
        return this.prisma.exactAnswer.findFirst({
            where: { id, businessAccountId },
            include: {
                questions: {
                    select: { id: true, questionText: true, isActive: true, createdAt: true },
                },
                createdByAdmin: {
                    select: { id: true, displayName: true },
                },
                updatedByAdmin: {
                    select: { id: true, displayName: true },
                },
            },
        });
    }
}
//# sourceMappingURL=exact-answer-service.js.map