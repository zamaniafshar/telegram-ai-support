import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createServices } from '../../src/app.js';
import { buildServer } from '../../src/http/server.js';
import { OpenAiAdapter } from '../../src/ai/openai.js';
import { OpenAiQueryRewriterModel } from '../../src/ai/query-rewriter.js';
import { QdrantVectorStore, type ExactVectorPoint } from '../../src/retrieval/qdrant.js';
import { AdminNotifier } from '../../src/telegram-admin/notifier.js';
import { TelegramBotApiClient } from '../../src/telegram-business/client.js';
import { silentLogger, testConfig } from '../helpers.js';

const replyDecisionModel = 'test/continuation-decisions';
const config = testConfig({
  NODE_ENV: 'development',
  REPLY_DECISION_MODEL: replyDecisionModel,
  MINI_APP_DEV_ADMIN_ID: '500',
  MESSAGE_DEBOUNCE_MS: '0',
  AI_ABUSE_PROTECTION_ENABLED: 'false',
});
const business = randomUUID();
const registration = 'چطور ثبت‌نام کنم؟';
const first = 'قبلاً ثبت‌نام کردید؟';
const format = 'کلاس حضوری می‌خواید یا آنلاین؟';
const online = 'لینک کلاس: <کلاس من>\n\nکد **A** & B';
const onsite = 'برای کلاس حضوری به دفتر مراجعه کنید.';
const addressRequest = 'راستی آدرس شعبه‌تون کجاست؟';
const address = 'آدرس شعبه خیابان بهار، پلاک ۱۷.';
const clarify = 'لطفاً بگید کدوم روش رو ترجیح می‌دید.';
const recover = 'هر وقت آماده بودید، شیوه شرکت در کلاس رو بگید.';
const thanks = 'خیلی از راهنمایی شما ممنونم.';
const thanksReply = 'خواهش می‌کنم.';
const newStudent = 'فرم هنرجوی جدید را تکمیل کنید.';
const firstMeanings = ['مشتری قبلاً هنرجوی مجموعه بوده است', 'اولین ثبت‌نام مشتری است'];
const formatMeanings = ['حضور فیزیکی در محل آموزش', 'شرکت از راه دور'];
let sequence = 10;
const timestamp = () => Math.floor(Date.now() / 1000);
let db: PrismaClient;
let services: ReturnType<typeof createServices>;
let api: Awaited<ReturnType<typeof buildServer>>;
let sessionHeaders: Record<string, string>;
let formatId: string;
let onlineId: string;
const sent: { chat: number; text: string }[] = [];
const vectors = new Map<number, ExactVectorPoint>();
const vocabulary: string[] = [];
const decisions: { question: string; reply: string; options: { meaning: string }[] }[] = [];
const supportRequests: string[][] = [];
let failOnceOnText: string | undefined;
let duringDecision: (() => Promise<void>) | undefined;
let providerResult:
  { kind: string; option: number | null } | 'failure' | 'malformed' | 'wrong_model' = 'failure';

async function start() {
  db = new PrismaClient();
  services = createServices(config, silentLogger, db);
  api = await buildServer(config, services, silentLogger);
}

async function stop() {
  await api.close();
  await db.$disconnect();
}

async function manage(method: 'GET' | 'POST' | 'PUT' | 'PATCH', suffix: string, payload?: object) {
  return api.inject({
    method,
    url: `/api/v1/businesses/${business}/exact-answers${suffix}`,
    headers: { ...sessionHeaders, 'idempotency-key': randomUUID() },
    ...(payload ? { payload } : {}),
  });
}

async function createAnswer(content: string, questions: string[] = [], messages = [content]) {
  const response = await manage('POST', '', { name: content.slice(0, 100), messages, questions });
  expect(response.statusCode, response.body).toBe(200);
  return response.json<{ data: { id: string } }>().data.id;
}

async function configure(
  id: string,
  meanings: string[],
  targets: string[],
  clarification: string,
  recovery: string,
) {
  const response = await manage('PUT', `/${id}/continuations`, {
    continuations: {
      clarification,
      recovery,
      options: meanings.map((meaning, i) => ({ meaning, targetId: targets[i] })),
    },
  });
  expect(response.statusCode, response.body).toBe(200);
}

async function webhook(payload: object) {
  const response = await api.inject({
    method: 'POST',
    url: config.telegram.businessWebhookPath,
    headers: { 'x-telegram-bot-api-secret-token': config.telegram.businessWebhookSecret },
    payload,
  });
  expect(response.statusCode, response.body).toBe(200);
}

function incoming(chat: number, text: string) {
  const id = ++sequence;
  return {
    update_id: id,
    business_message: {
      message_id: id,
      date: timestamp(),
      business_connection_id: 'connection',
      chat: { id: chat, type: 'private' },
      from: { id: chat, is_bot: false },
      text,
    },
  };
}

async function turn(chat: number, text: string, expected: string | null) {
  const message = incoming(chat, text);
  const offset = sent.length;
  await webhook(message);
  await services.conversations.runBatch('worker');
  expect(sent.slice(offset)).toEqual(expected === null ? [] : [{ chat, text: expected }]);
  return message;
}

async function reply(
  chat: number,
  question: string,
  text: string,
  result: typeof providerResult,
  expected: string,
) {
  const offset = decisions.length;
  providerResult = result;
  const message = await turn(chat, text, expected);
  expect(decisions.slice(offset)).toEqual([
    {
      question,
      reply: text,
      options: (question === first ? firstMeanings : formatMeanings).map((meaning, option) => ({
        meaning,
        option,
      })),
    },
  ]);
  return message;
}
const match = (option: number) => ({ kind: 'match', option });
const ambiguous = { kind: 'ambiguous', option: null };
async function enterFormat(chat: number) {
  await turn(chat, registration, first);
  await reply(chat, first, 'پارسال هنرجوتون بودم', match(0), format);
}
async function ordinaryAddress(chat: number) {
  const before = decisions.length;
  await turn(chat, addressRequest, address);
  expect(decisions).toHaveLength(before);
}

beforeAll(async () => {
  // All external services are controlled at their transport or adapter boundary.
  vi.spyOn(AdminNotifier.prototype, 'enqueue').mockResolvedValue(undefined);
  vi.spyOn(OpenAiAdapter.prototype, 'embed').mockImplementation(async (texts) =>
    texts.map((text) => {
      if (!vocabulary.includes(text)) vocabulary.push(text);
      return [vocabulary.indexOf(text)];
    }),
  );
  vi.spyOn(QdrantVectorStore.prototype, 'upsertExactQuestions').mockImplementation(
    async (points) => {
      for (const point of points) vectors.set(point.vector[0] ?? -1, point);
    },
  );
  vi.spyOn(QdrantVectorStore.prototype, 'searchExactQuestions').mockImplementation(
    async ({ vector }) => {
      const point = vectors.get(vector[0] ?? -1);
      return point ? [{ ...point.payload, score: 1 }] : [];
    },
  );
  vi.spyOn(QdrantVectorStore.prototype, 'search').mockResolvedValue([]);
  vi.spyOn(OpenAiQueryRewriterModel.prototype, 'rewrite').mockImplementation(
    async (input) => input.text,
  );
  vi.spyOn(TelegramBotApiClient.prototype, 'readBusinessMessage').mockResolvedValue(undefined);
  vi.spyOn(TelegramBotApiClient.prototype, 'sendChatAction').mockResolvedValue(undefined);
  vi.spyOn(TelegramBotApiClient.prototype, 'sendMessage').mockImplementation(async (id, text) => {
    if (text === failOnceOnText) {
      failOnceOnText = undefined;
      throw new Error('Simulated pre-delivery transport failure');
    }
    sent.push({ chat: Number(id), text });
    return { message_id: ++sequence, date: timestamp(), chat: { id: Number(id), type: 'private' } };
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: unknown, init: RequestInit) => {
      if (typeof init.body === 'string' && String(_url).endsWith('/responses')) {
        const body = JSON.parse(init.body) as { input: { role: string; content: string }[] };
        const payload = JSON.parse(
          body.input.find(({ role }) => role === 'user')?.content ?? '',
        ) as {
          CURRENT_MESSAGE_BATCH: { text: string }[];
        };
        const texts = payload.CURRENT_MESSAGE_BATCH.map(({ text }) => text);
        supportRequests.push(texts);
        const decision =
          texts[0] === thanks
            ? {
                decision: 'SOCIAL_REPLY',
                reason: 'Thanks',
                answer: thanksReply,
                supportingChunkIds: [],
              }
            : {
                decision: 'HANDOFF',
                reason: 'Missing business facts',
                answer: null,
                supportingChunkIds: [],
              };
        return Response.json({
          object: 'response',
          output: [
            {
              type: 'message',
              content: [
                { type: 'output_text', text: JSON.stringify({ ...decision, confidence: 1 }) },
              ],
            },
          ],
        });
      }
      if (typeof init.body !== 'string' || !String(_url).endsWith('/decisions'))
        throw new Error('Unexpected provider request');
      const body = JSON.parse(init.body) as {
        model: string;
        state: { 'پیام قبلی پشتیبانی': string; 'پاسخ جدید مشتری': string };
        questions: { route: { criteria: Record<string, string> } };
      };
      if (body.model !== replyDecisionModel) throw new Error('Unexpected model');
      const options = Object.entries(body.questions.route.criteria)
        .filter(([key]) => key.startsWith('option_'))
        .map(([, meaning], option) => ({ meaning, option }));
      decisions.push({
        question: body.state['پیام قبلی پشتیبانی'],
        reply: body.state['پاسخ جدید مشتری'],
        options,
      });
      await duringDecision?.();
      if (providerResult === 'failure') return new Response('{}', { status: 503 });
      const result = typeof providerResult === 'string' ? match(1) : providerResult;
      const choice = result.kind === 'match' ? `option_${result.option}` : result.kind;
      return Response.json({
        model: providerResult === 'wrong_model' ? 'other' : replyDecisionModel,
        answers: {
          route:
            providerResult === 'malformed'
              ? 'internal explanation'
              : { type: 'choice', choice, confidence: 0.98 },
        },
      });
    }),
  );
  await start();
  await db.businessAccount.create({
    data: { id: business, name: 'Test business', telegramAccountUserId: 500n },
  });
  await db.admin.create({
    data: {
      id: randomUUID(),
      telegramUserId: 500n,
      role: 'OWNER',
      businessAccess: { create: { businessAccountId: business } },
    },
  });
  const login = await api.inject({ method: 'POST', url: '/api/v1/auth/development' });
  expect(login.statusCode, login.body).toBe(200);
  sessionHeaders = {
    cookie: String(login.headers['set-cookie']).split(';')[0] ?? '',
    'x-csrf-token': login.json<{ data: { csrfToken: string } }>().data.csrfToken,
  };
  await webhook({
    update_id: 1,
    business_connection: {
      id: 'connection',
      user: { id: 500, is_bot: false },
      user_chat_id: 500,
      date: timestamp(),
      is_enabled: true,
      rights: { can_reply: true },
    },
  });
  onlineId = await createAnswer(online);
  const onsiteId = await createAnswer(onsite);
  const freshId = await createAnswer(newStudent);
  await createAnswer(address, [addressRequest, 'حضوری']);
  formatId = await createAnswer(format);
  await configure(formatId, formatMeanings, [onsiteId, onlineId], clarify, recover);
  const firstId = await createAnswer(first, [registration]);
  await configure(
    firstId,
    firstMeanings,
    [formatId, freshId],
    'لطفاً سابقه ثبت‌نام رو بگید.',
    'اگر آماده هستید بگید قبلاً ثبت‌نام کردید؟',
  );
});

afterAll(async () => {
  await stop();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('delivers the configured nested paraphrase path verbatim across a worker restart and resumes ordinary support', async () => {
  await enterFormat(101);
  await stop();
  await start();
  await reply(101, format, 'از خونه می‌خوام شرکت کنم', match(1), online);
  await ordinaryAddress(101);
});

it('clarifies ambiguous and mixed replies, recovers from unrelated remarks, and accepts a correction', async () => {
  await enterFormat(102);
  await reply(102, format, 'آره', ambiguous, clarify);
  await reply(102, format, 'ممنون', { kind: 'unrelated', option: null }, recover);
  await reply(102, format, 'آنلاین میام، کتابا کی ارسال میشن؟', ambiguous, clarify);
  await reply(102, format, 'آنلاین نه، حضوری', match(0), onsite);
  await ordinaryAddress(102);
});

it('routes a new topic through ordinary support and releases the previous question', async () => {
  await enterFormat(103);
  await reply(103, format, addressRequest, { kind: 'new_topic', option: null }, address);
  const offset = decisions.length;
  await turn(103, 'حضوری', address);
  expect(decisions).toHaveLength(offset);
});

it('retains the question after a provider failure, malformed decision, unknown option or unexpected model', async () => {
  await enterFormat(104);
  for (const failure of ['failure', 'malformed', match(75), 'wrong_model'] as const) {
    await reply(104, format, 'آنلاین', failure, recover);
  }
  await reply(104, format, 'حضوری', match(0), onsite);
  await ordinaryAddress(104);
});

it('saves optional fallbacks with the answer and routes the same reply to ordinary support or handoff', async () => {
  const question = 'مایلید فیلم کلاس را ببینید؟';
  const trigger = 'فیلم کلاس موجوده؟';
  const options = [{ meaning: 'مشتری مایل به دیدن فیلم است', targetId: onlineId }];
  const literalRecovery = '  دوباره بفرمایید.\n\n***\n<b>متن ساده</b>  ';
  const created = await manage('POST', '', {
    name: 'فیلم کلاس',
    messages: [question],
    questions: [trigger],
    continuations: { options, recovery: literalRecovery },
  });
  expect(created.statusCode, created.body).toBe(200);
  const { id } = created.json<{ data: { id: string } }>().data;
  const getConversation = (chat: number) =>
    db.conversation.findFirstOrThrow({ where: { telegramChatId: BigInt(chat) } });

  await turn(120, trigger, question);
  providerResult = { kind: 'unrelated', option: null };
  await turn(120, 'باشه مرسی', literalRecovery);
  expect((await getConversation(120)).pendingQuestion).toMatchObject({ question });
  providerResult = ambiguous;
  const aiOffset = supportRequests.length;
  const aiTurn = await turn(120, thanks, thanksReply);
  expect(supportRequests.slice(aiOffset)).toEqual([[thanks]]);
  expect((await getConversation(120)).pendingQuestion).toBeNull();
  const afterReply = sent.length;
  await webhook(aiTurn);
  expect(await services.conversations.runBatch('worker')).toBe(0);
  expect(sent).toHaveLength(afterReply);

  const literalClarification = '  لطفاً روشن‌تر بگید.  ';
  const edited = await manage('PATCH', `/${id}`, {
    name: 'فیلم جلسه',
    continuations: { options, clarification: literalClarification, recovery: ' \n\t' },
  });
  expect(edited.statusCode, edited.body).toBe(200);
  expect(await db.exactAnswer.findUniqueOrThrow({ where: { id } })).toMatchObject({
    name: 'فیلم جلسه',
    continuations: { options, clarification: literalClarification, recovery: ' \n\t' },
  });
  await turn(121, trigger, question);
  providerResult = ambiguous;
  await turn(121, 'شاید', literalClarification);
  providerResult = 'malformed';
  await turn(121, thanks, thanksReply);
  expect((await getConversation(121)).pendingQuestion).toBeNull();

  const cleared = await manage('PATCH', `/${id}`, {
    continuations: { options, clarification: '' },
  });
  expect(cleared.statusCode, cleared.body).toBe(200);
  expect((await db.exactAnswer.findUniqueOrThrow({ where: { id } })).continuations).toEqual({
    options,
    clarification: '',
  });
  await turn(122, trigger, question);
  providerResult = ambiguous;
  const unsupported = 'هم فیلم رو می‌خوام هم وضعیت بازپرداخت من چیه؟';
  const handoffOffset = supportRequests.length;
  const handoffTurn = await turn(
    122,
    unsupported,
    config.handoff.customerMessageEnabled ? config.handoff.customerMessage : null,
  );
  const conversation = await getConversation(122);
  expect(conversation).toMatchObject({ mode: 'HUMAN', pendingQuestion: null });
  expect(supportRequests.slice(handoffOffset)).toEqual([[unsupported]]);
  const afterHandoff = sent.length;
  await webhook(handoffTurn);
  expect(await services.conversations.runBatch('worker')).toBe(0);
  expect(sent).toHaveLength(afterHandoff);
});

it.each([{ clarification: '' }, { recovery: ' \t' }, {}])(
  'accepts and preserves optional fallback fields on create and edit (%j)',
  async (fallbacks) => {
    const options = [{ meaning: 'مشتری مایل به دیدن فیلم است', targetId: onlineId }];
    const created = await manage('POST', '', {
      name: 'فیلم کلاس',
      messages: ['مایلید فیلم کلاس را ببینید؟'],
      questions: [],
      continuations: { options, ...fallbacks },
    });
    expect(created.statusCode, created.body).toBe(200);
    const { id } = created.json<{ data: { id: string } }>().data;
    const saved = () => db.exactAnswer.findUniqueOrThrow({ where: { id } });
    expect((await saved()).continuations).toEqual({ options, ...fallbacks });

    const renamed = await manage('PATCH', `/${id}`, { name: 'فیلم جلسه' });
    expect(renamed.statusCode, renamed.body).toBe(200);
    expect((await saved()).continuations).toEqual({ options, ...fallbacks });

    const edited = await manage('PATCH', `/${id}`, { continuations: { options, ...fallbacks } });
    expect(edited.statusCode, edited.body).toBe(200);
    expect((await saved()).continuations).toEqual({ options, ...fallbacks });
  },
);

it('keeps overlapping chats independent and ignores duplicate updates before and after a turn', async () => {
  await enterFormat(105);
  const pending = incoming(106, registration);
  await webhook(pending);
  await webhook(pending);
  const other = incoming(105, 'آره');
  await webhook(other);
  providerResult = ambiguous;
  const offset = sent.length;
  await services.conversations.runBatch('worker');
  expect(sent.slice(offset).sort((a, b) => a.chat - b.chat)).toEqual([
    { chat: 105, text: clarify },
    { chat: 106, text: first },
  ]);
  const nested = await reply(106, first, 'آره', match(0), format);
  await webhook(nested);
  await webhook(other);
  expect(await services.conversations.runBatch('worker')).toBe(0);
  expect(sent).toHaveLength(offset + 3);
  await reply(105, format, 'خونه می‌مونم', match(1), online);
  await reply(106, format, 'خودم میام', match(0), onsite);
});

it('sends the alternative first-turn terminal answer and preserves standalone FAQs', async () => {
  await ordinaryAddress(107);
  await turn(107, registration, first);
  await reply(
    107,
    first,
    'نه خواهرم شاگردتون بود، من تازه میخوام ثبت‌نام کنم',
    match(1),
    newStudent,
  );
  await ordinaryAddress(107);
});

it('yields to human handoff and does not reopen a stale question after AI resumes', async () => {
  await enterFormat(108);
  const offset = decisions.length;
  await turn(
    108,
    'به اپراتور وصل کن',
    config.handoff.customerMessageEnabled ? config.handoff.customerMessage : null,
  );
  await turn(108, 'حضوری', null);
  const conversation = await db.conversation.findFirstOrThrow({ where: { telegramChatId: 108n } });
  expect(conversation.mode).toBe('HUMAN');
  expect(conversation.pendingQuestion).toBeNull();
  expect(decisions).toHaveLength(offset);
  await services.handoffs.enableAiNow(business, conversation.id, await db.admin.findFirstOrThrow());
  await ordinaryAddress(108);
});

it('reuses an approved target, removes a graph for future customers, and honors the question already delivered', async () => {
  const request = 'شرکت در کارگاه چطوریه؟';
  const workshop = 'برای کارگاه هم از راه دور شرکت می‌کنید؟';
  const root = await createAnswer(workshop, [request]);
  await configure(root, ['تمایل به شرکت از راه دور'], [onlineId], clarify, recover);
  await turn(109, request, workshop);
  expect((await manage('PUT', `/${root}/continuations`, { continuations: null })).statusCode).toBe(
    200,
  );
  providerResult = match(0);
  await turn(109, 'بله', online);
  await ordinaryAddress(109);
  await turn(110, request, workshop);
  await ordinaryAddress(110);
});

it('rejects unknown targets and recovers when a previously approved target is deactivated', async () => {
  const invalid = await manage('PUT', `/${formatId}/continuations`, {
    continuations: {
      options: [{ meaning: 'test', targetId: randomUUID() }],
      clarification: clarify,
      recovery: recover,
    },
  });
  expect(invalid.statusCode).toBe(400);
  await enterFormat(111);
  expect((await manage('PATCH', `/${onlineId}/active`, { isActive: false })).statusCode).toBe(200);
  await reply(111, format, 'از راه دور', match(1), recover);
  await reply(111, format, 'پس حضوری میام', match(0), onsite);
  await ordinaryAddress(111);

  const existing = await db.exactAnswer.findUniqueOrThrow({ where: { id: formatId } });
  const options = (existing.continuations as { options: object[] }).options;
  const cleared = await manage('PATCH', `/${formatId}`, {
    continuations: { options, clarification: clarify, recovery: '' },
  });
  expect(cleared.statusCode, cleared.body).toBe(200);
  expect(
    (await db.exactAnswer.findUniqueOrThrow({ where: { id: formatId } })).continuations,
  ).toEqual({
    options,
    clarification: clarify,
    recovery: '',
  });
});

it('suppresses an in-flight branch when a human takes control during model inference', async () => {
  await enterFormat(112);
  const conversation = await db.conversation.findFirstOrThrow({ where: { telegramChatId: 112n } });
  duringDecision = async () => {
    await services.handoffs.activate(conversation.id, 'MANUAL_TAKEOVER');
  };
  const offset = sent.length;
  providerResult = match(0);
  try {
    await turn(112, 'حضوری', null);
  } finally {
    duringDecision = undefined;
  }
  expect((await db.conversation.findUniqueOrThrow({ where: { id: conversation.id } })).mode).toBe(
    'HUMAN',
  );
  expect(sent.slice(offset)).toEqual([]);
  await turn(112, 'از خونه', null);
  await services.handoffs.enableAiNow(business, conversation.id, await db.admin.findFirstOrThrow());
  await ordinaryAddress(112);
});

it('resumes a partly delivered answer after restart before interpreting another queued reply', async () => {
  const opening = 'جزئیات سفارش را می‌خواهید؟';
  const firstBubble = 'الف '.repeat(1024);
  const secondBubble = 'پیگیری کنیم؟';
  const followup = firstBubble + '\n\n' + secondBubble;
  const finish = 'درخواست پیگیری ثبت شد.';
  const finishId = await createAnswer(finish);
  const followupId = await createAnswer(followup, [], [firstBubble, secondBubble]);
  const rootId = await createAnswer(opening, ['جزئیات سفارش']);
  await configure(rootId, ['درخواست جزئیات'], [followupId], clarify, recover);
  await configure(followupId, ['مشتری پیگیری می‌خواهد'], [finishId], clarify, recover);
  await turn(113, 'جزئیات سفارش', opening);
  providerResult = match(0);
  failOnceOnText = secondBubble;
  const input = await turn(113, 'آره', firstBubble);
  const ack = vi.mocked(TelegramBotApiClient.prototype.readBusinessMessage);
  const ackArgs = ['connection', 113n, BigInt(input.business_message.message_id)] as const;
  expect(ack).not.toHaveBeenCalledWith(...ackArgs);
  const calls = decisions.length;
  await webhook(input);
  await stop();
  await start();
  await webhook(incoming(113, 'بله لطفاً'));
  const offset = sent.length;
  await services.conversations.runBatch('restarted-worker');
  expect(sent.slice(offset)).toEqual([{ chat: 113, text: secondBubble }]);
  expect(ack).toHaveBeenCalledWith(...ackArgs);
  expect(decisions).toHaveLength(calls);
  await services.conversations.runBatch('restarted-worker');
  expect(sent.slice(offset + 1)).toEqual([{ chat: 113, text: finish }]);
  expect(decisions.at(-1)?.question).toBe(followup);
  await ordinaryAddress(113);
});

it('saves ordered bubbles through the API and acknowledges each input after the final send', async () => {
  const trigger = 'چطور هر دو پیام را ببینم؟';
  const messages = ['  first *** literal *** stars\n\n\nmore  ', 'second'];
  const id = await createAnswer('ordered', [trigger + '\nجزئیات'], messages);
  expect(
    (await manage('GET', `/${id}`)).json<{ data: { messages: string[] } }>().data.messages,
  ).toEqual(messages);
  for (const invalid of [[], ['ok', '  '], [42], ['x'.repeat(4097)]]) {
    expect((await manage('PATCH', `/${id}`, { messages: invalid })).statusCode).toBe(400);
  }
  const input = incoming(124, trigger);
  const second = incoming(124, 'جزئیات');
  await webhook(input);
  await webhook(second);
  const offset = sent.length;
  const ack = vi.mocked(TelegramBotApiClient.prototype.readBusinessMessage);
  const firstAckIndex = ack.mock.calls.length;
  ack.mockImplementationOnce(async () => {
    throw new Error('read permission denied');
  });
  await services.conversations.runBatch('worker');
  expect(sent.slice(offset).map((x) => x.text)).toEqual(messages);
  expect(ack).toHaveBeenCalledWith('connection', 124n, BigInt(input.business_message.message_id));
  expect(ack).toHaveBeenCalledWith('connection', 124n, BigInt(second.business_message.message_id));
  expect(ack.mock.invocationCallOrder[firstAckIndex]).toBeGreaterThan(
    vi.mocked(TelegramBotApiClient.prototype.sendMessage).mock.invocationCallOrder.at(-1) ??
      Infinity,
  );
  await webhook(input);
  await services.conversations.runBatch('worker');
  expect(sent.slice(offset)).toHaveLength(2);
});
