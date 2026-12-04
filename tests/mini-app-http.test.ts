import { afterEach, describe, expect, it } from 'vitest';
import { buildServer } from '../src/http/server.js';
import { createLogger, type LogRecord } from '../src/observability/logger.js';
import { silentLogger, testConfig } from './helpers.js';

const apps: { close(): Promise<void> }[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe('Mini App HTTP delivery', () => {
  it('logs the original continuation save error with the request ID', async () => {
    const config = testConfig({ LOG_LEVEL: 'silent' });
    const logger = createLogger(config);
    const records: LogRecord[] = [];
    logger.attachSink?.((record) => records.push(record));
    const original = 'The column ExactAnswer.continuations does not exist in the current database.';
    const app = await buildServer(
      config,
      {
        miniAppAuth: { requireSession: async () => ({}), verifyCsrf: async () => undefined },
        miniAppManagement: {
          setContinuations: async () => {
            throw Object.assign(new Error(original), { code: 'P2022' });
          },
        },
      } as never,
      logger,
    );
    apps.push(app);

    const id = '143d4482-b6d6-4d81-82f5-f89614f617fa';
    const response = await app.inject({
      method: 'PUT',
      url: `/api/v1/businesses/${id}/exact-answers/${id}/continuations`,
      headers: { 'idempotency-key': id },
      payload: { continuations: null },
    });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toMatchObject({ error: { code: 'INTERNAL_ERROR' } });
    expect(records).toContainEqual(
      expect.objectContaining({
        reqId: response.headers['x-request-id'],
        err: expect.objectContaining({ message: original, code: 'P2022' }),
      }),
    );
  });

  it('serves the RTL application shell for a deep link with a restrictive Telegram-compatible CSP', async () => {
    const app = await buildServer(
      testConfig(),
      {
        health: { readiness: async () => ({ ready: true }) },
        miniAppAuth: {},
        miniAppManagement: {},
      } as never,
      silentLogger,
    );
    apps.push(app);

    const response = await app.inject({
      method: 'GET',
      url: '/mini-app/handoffs/conversation-1?business=business-1',
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('text/html');
    expect(response.body).toContain('<html lang="fa" dir="rtl">');
    expect(response.body).toMatch(/\/mini-app\/assets\/index-[^"']+\.js/);
    expect(response.headers['content-security-policy']).toContain(
      "script-src 'self' https://telegram.org",
    );
    expect(response.headers['content-security-policy']).not.toContain("'unsafe-inline'");
  });

  it('serves JavaScript and CSS with explicit safe content types', async () => {
    const app = await buildServer(
      testConfig(),
      {
        health: { readiness: async () => ({ ready: true }) },
        miniAppAuth: {},
        miniAppManagement: {},
      } as never,
      silentLogger,
    );
    apps.push(app);

    const index = await app.inject({ method: 'GET', url: '/mini-app/' });
    const scriptPath = /src="([^"]+\.js)"/.exec(index.body)?.[1];
    const stylePath = /href="([^"]+\.css)"/.exec(index.body)?.[1];
    expect(scriptPath).toBeDefined();
    expect(stylePath).toBeDefined();
    if (!scriptPath || !stylePath) throw new Error('Built Mini App assets are missing');
    const [script, style] = await Promise.all([
      app.inject({ method: 'GET', url: scriptPath }),
      app.inject({ method: 'GET', url: stylePath }),
    ]);
    expect(script.statusCode).toBe(200);
    expect(script.headers['content-type']).toContain('text/javascript');
    expect(style.statusCode).toBe(200);
    expect(style.headers['content-type']).toContain('text/css');
  });
});
