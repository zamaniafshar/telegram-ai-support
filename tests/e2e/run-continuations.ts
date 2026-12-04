// Use the application's Prisma schema with a private SQLite database. Only the
// provider-specific column types and MySQL full-text index differ in this test.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
const directory = mkdtempSync(resolve('node_modules/.continuations-'));
const schemaPath = join(directory, 'schema.prisma');
const env = {
  ...process.env,
  DATABASE_URL: `file:${join(directory, 'test.db')}`,
  CONTINUATIONS_TEST_CLIENT: join(directory, 'client/index.js'),
};
function run(script: string, args: string[]) {
  const result = spawnSync(process.execPath, [script, ...args], { env, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`${script} exited with ${result.status ?? result.signal}`);
}
try {
  const schema = readFileSync('prisma/schema.prisma', 'utf8')
    .replace('provider = "mysql"', 'provider = "sqlite"')
    .replace('engineType    = "binary"', 'engineType    = "library"')
    .replace(/binaryTargets\s*=.*\n/, 'output = "./client"\n')
    .replace(/\s+@db\.\w+(?:\([^)]*\))?/g, '')
    .replace(/^\s*@@fulltext\(.*\)$/gm, '');
  writeFileSync(schemaPath, schema);
  writeFileSync(join(directory, 'test.db'), '');
  run('node_modules/prisma/build/index.js', ['db', 'push', '--schema', schemaPath]);
  run('node_modules/vitest/vitest.mjs', ['run', '--config', 'tests/e2e/vitest.config.ts']);
} finally {
  rmSync(directory, { recursive: true, force: true });
}
