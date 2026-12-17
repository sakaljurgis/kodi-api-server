import { randomUUID } from 'crypto';
import { tmpdir } from 'os';
import { join } from 'path';

/**
 * Runs before each spec file. The tests have an environment of their own: the
 * same with and without a .env, none of its passwords, and not its data.
 */
jest.mock('dotenv', () => ({ config: () => ({}) }));

// (read when the config is imported) not there unless the spec starts the app
process.env.DATA_ROOT = join(tmpdir(), 'kodi-api-server-test-' + randomUUID());
process.env.DB_FILENAME = 'test.sqlite';
delete process.env.BACKUP_FOLDER;
