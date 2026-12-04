import { expect, it } from 'vitest';
import { parseReplyDecision } from '../src/ai/reply-decision.js';

const model = 'test/reply-decisions';

it('accepts only current choices and clarifies a low-confidence result', () => {
  const parse = (choice: string, confidence: number) =>
    parseReplyDecision(
      { model, answers: { route: { type: 'choice', choice, confidence } } },
      ['first', 'second'],
      model,
    );
  expect(parse('option_1', 0.95)).toEqual({ kind: 'match', option: 1 });
  expect(parse('option_1', 0.45)).toEqual({ kind: 'ambiguous', option: null });
  expect(() => parse('option_2', 0.99)).toThrow();
  expect(() => parse('new_topic', 1.2)).toThrow();
  expect(() => parseReplyDecision('bad response', [], model)).toThrow();
});
