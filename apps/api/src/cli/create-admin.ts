/**
 * Creates a platform admin (DECISIONS Q-15: admins are never created through the API).
 *
 *   pnpm --filter api build
 *   pnpm --filter api admin:create --email admin@example.com [--name "Ops Admin"]
 *
 * The password is read from the terminal without echo, or from the first line of stdin when
 * piped (CI). It is never accepted as an argument, so it cannot end up in shell history or `ps`.
 */
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { PasswordHasher } from '@nestjs/authentication';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@hobbi/validation';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { z } from 'zod';
import { buildPoolConfig } from '../database/pool-config.js';
import { isUniqueViolation } from '../database/errors.js';
import * as schema from '../database/schema/index.js';

const Env = z.object({
  DATABASE_URL: z.url(),
  DATABASE_SSL: z.enum(['disable', 'require', 'verify-full']).default('disable'),
  AUTH_PASSWORD_LOG_N: z.coerce.number().int().min(10).max(20).default(17),
});

async function readPassword(prompt: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
  if (process.stdin.isTTY) {
    process.stdout.write(prompt);
    // Mute echo: readline writes keystrokes through _writeToOutput.
    (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = () => undefined;
  }
  const line = await new Promise<string>((resolve) => rl.once('line', resolve));
  rl.close();
  if (process.stdin.isTTY) process.stdout.write('\n');
  return line;
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { email: { type: 'string' }, name: { type: 'string' } } });
  const email = z.email().parse(values.email?.trim().toLowerCase());
  const displayName = z.string().trim().min(1).max(60).parse(values.name ?? 'Administrator');
  const env = Env.parse(process.env);

  const password = await readPassword(`Password for ${email}: `);
  if (password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
    throw new Error(`Password must be ${PASSWORD_MIN_LENGTH}–${PASSWORD_MAX_LENGTH} characters`);
  }

  const pool = new Pool(buildPoolConfig({ url: env.DATABASE_URL, ssl: env.DATABASE_SSL, max: 1, queryTimeoutMs: 30_000, applicationName: 'hobbi-cli' }));
  const db = drizzle({ client: pool, schema, casing: 'snake_case' });
  try {
    const passwordHash = await new PasswordHasher({ logN: env.AUTH_PASSWORD_LOG_N }).hash(password);
    const id = await db.transaction(async (tx) => {
      const [user] = await tx
        .insert(schema.users)
        .values({ email, passwordHash, accountType: 'admin' })
        .returning({ id: schema.users.id });
      await tx.insert(schema.userProfiles).values({ userId: user!.id, displayName, dateOfBirth: null });
      return user!.id;
    });
    console.log(JSON.stringify({ msg: 'admin created', id }));
  } catch (error) {
    if (isUniqueViolation(error, 'users_email_lower_uq')) throw new Error('An account with this email already exists');
    throw error;
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
