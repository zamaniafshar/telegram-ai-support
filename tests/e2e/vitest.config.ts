import { defineConfig } from 'vitest/config';
const client = process.env['CONTINUATIONS_TEST_CLIENT'];
if (!client) throw new Error('Use npm run test:continuations to create an isolated test database');
export default defineConfig({
  resolve: { alias: { '@prisma/client': client } },
  test: { include: ['tests/e2e/*.e2e.ts'], environment: 'node' },
});
