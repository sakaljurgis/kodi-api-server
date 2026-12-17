/**
 * Runs before each spec file. The tests have an environment of their own: the
 * same with and without a .env, none of its passwords, and not its data.
 */
jest.mock('dotenv', () => ({ config: () => ({}) }));

process.env.DATA_ROOT = '/nonexistent/kodi-api-server-tests';
process.env.DB_FILENAME = 'test.sqlite';
