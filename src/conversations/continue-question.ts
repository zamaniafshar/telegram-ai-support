import type { PrismaClient } from '@prisma/client';
import type { Logger } from 'pino';
import type { ReplyDecisionModel } from '../ai/reply-decision.js';
import {
  storedMessages,
  pendingQuestionFor,
  type PendingQuestion,
} from '../knowledge/continuations.js';

export class QuestionContinuation {
  constructor(
    private readonly db: PrismaClient,
    private readonly model: Pick<ReplyDecisionModel, 'decide'>,
    private readonly logger: Logger,
  ) {}

  async resolve(pending: PendingQuestion, reply: string, businessAccountId: string) {
    let decision;
    try {
      decision = await this.model.decide({
        question: pending.question,
        meanings: pending.options.map((o) => o.meaning),
        reply,
      });
    } catch {
      this.logger.warn({ businessAccountId }, 'reply decision unavailable or invalid');
      return { answer: pending.recovery, next: pending, reason: 'DECISION_UNAVAILABLE' };
    }
    if (decision.kind === 'new_topic') return null;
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
