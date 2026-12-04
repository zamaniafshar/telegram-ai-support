import { storedMessages, pendingQuestionFor, } from '../knowledge/continuations.js';
export class QuestionContinuation {
    db;
    model;
    logger;
    constructor(db, model, logger) {
        this.db = db;
        this.model = model;
        this.logger = logger;
    }
    async resolve(pending, reply, businessAccountId) {
        let decision;
        try {
            decision = await this.model.decide({
                question: pending.question,
                meanings: pending.options.map((o) => o.meaning),
                reply,
            });
        }
        catch {
            this.logger.warn({ businessAccountId }, 'reply decision unavailable or invalid');
            return { answer: pending.recovery, next: pending, reason: 'DECISION_UNAVAILABLE' };
        }
        if (decision.kind === 'new_topic')
            return null;
        if (decision.kind === 'ambiguous')
            return { answer: pending.clarification, next: pending, reason: 'AMBIGUOUS' };
        if (decision.kind === 'match') {
            const target = pending.options[decision.option];
            if (target) {
                const answer = await this.db.exactAnswer.findFirst({
                    where: { id: target.targetId, businessAccountId, isActive: true },
                    select: { content: true, messages: true, continuations: true },
                });
                if (answer)
                    return {
                        messages: storedMessages(answer),
                        answer: answer.content,
                        next: pendingQuestionFor(answer),
                        reason: 'MATCH',
                    };
            }
        }
        return {
            answer: pending.recovery,
            next: pending,
            reason: decision.kind === 'match' ? 'TARGET_UNAVAILABLE' : 'UNRELATED',
        };
    }
}
//# sourceMappingURL=continue-question.js.map