import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import OpenAI from 'openai';
import { replyDecisionModelSchema } from '../../src/config/env.js';
import { ReplyDecisionModel } from '../../src/ai/reply-decision.js';

const scenarios = z
  .array(
    z.object({
      question: z.string(),
      meanings: z.array(z.string()),
      examples: z.array(
        z.tuple([
          z.string(),
          z.enum(['match', 'ambiguous', 'new_topic', 'unrelated']),
          z.number().nullable(),
        ]),
      ),
    }),
  )
  .parse(JSON.parse(await readFile(new URL('./persian-replies.json', import.meta.url), 'utf8')));
const key = process.env['OPENAI_API_KEY'];
if (!key) throw new Error('Set OPENAI_API_KEY to run the live Persian evaluation.');
const modelId = replyDecisionModelSchema.parse(process.env['REPLY_DECISION_MODEL']);
const model = new ReplyDecisionModel({
  apiKey: key,
  replyDecisionModel: modelId,
  baseUrl: process.env['OPENAI_BASE_URL'] ?? 'https://nano-gpt.com/api/v1',
  timeoutMs: 20000,
});
let correct = 0;
let attempted = 0;
try {
  for (const { question, meanings, examples } of scenarios) {
    for (const [reply, kind, option] of examples) {
      const result = await model.decide({ question, meanings, reply });
      attempted++;
      if (result.kind === kind && result.option === option) correct++;
      else console.log(JSON.stringify({ reply, expected: { kind, option }, actual: result }));
    }
  }
  console.log(`${modelId}: ${correct}/${attempted} labeled examples correct.`);
  if (correct !== attempted) process.exitCode = 1;
} catch (error) {
  const status = error instanceof OpenAI.APIError ? error.status : undefined;
  const detail =
    error instanceof Error
      ? error.message.replaceAll(key, '[redacted]').slice(0, 400)
      : 'unavailable';
  console.error(
    `Evaluation incomplete for ${modelId} after ${attempted} decisions (${status ?? 'error'}: ${detail}).`,
  );
  process.exitCode = 1;
}
