import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPrismaClient } from '../src/database/prisma.js';
import { testConfig } from './helpers.js';

const { client, models } = vi.hoisted(() => ({
  client: vi.fn(function () {
    return {};
  }),
  models: [] as { name: string; fields: { name: string }[] }[],
}));

vi.mock('@prisma/client', () => ({
  PrismaClient: client,
  Prisma: { dmmf: { datamodel: { models } } },
}));

describe('application Prisma client', () => {
  beforeEach(() => {
    client.mockClear();
    models.splice(
      0,
      models.length,
      { name: 'ExactAnswer', fields: [{ name: 'continuations' }] },
      { name: 'Conversation', fields: [{ name: 'pendingQuestion' }] },
      { name: 'ConversationJob', fields: [{ name: 'continuationDelivery' }] },
    );
  });

  it('rejects an outdated generated client before creating the connection pool', () => {
    for (const model of models) {
      if (model.name !== 'Conversation') model.fields = [];
    }

    expect(() => createPrismaClient(testConfig())).toThrow(
      /ExactAnswer\.continuations.*ConversationJob\.continuationDelivery.*npm run prisma:generate/,
    );
    expect(client).not.toHaveBeenCalled();
  });

  it.each([
    ['production', '?sslaccept=strict', '?sslaccept=strict&connection_limit=2'],
    ['production', '?connection_limit=1', '?connection_limit=1'],
    ['development', '', ''],
  ])('uses the %s connection settings for %s', (nodeEnv, query, expectedQuery) => {
    const url = 'mysql://support:placeholder@localhost/support';

    createPrismaClient(testConfig({ NODE_ENV: nodeEnv, DATABASE_URL: `${url}${query}` }));

    expect(client).toHaveBeenCalledWith(
      expect.objectContaining({ datasourceUrl: `${url}${expectedQuery}` }),
    );
  });
});
