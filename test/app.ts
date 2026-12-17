import { mkdir, readFile, rm } from 'fs/promises';
import { join } from 'path';
import { INestApplication, Type } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import * as request from 'supertest';
import { DataSource } from 'typeorm';
import { createDatabase } from './database';

// torrents look for peers from the start: none here
jest.mock(
  'webtorrent',
  () =>
    class {
      get() {
        return null;
      }
    },
);

/** this spec file's own, see setup.ts; there while the app runs */
const dataFolder = process.env.DATA_ROOT;
/** the video files */
export const mediaFolder = join(dataFolder, 'media');
export const staticFolder = join(dataFolder, 'static');

/** the server as main.ts starts it, with its data in a temporary folder */
export class TestApp {
  private constructor(private readonly app: INestApplication) {}

  /** entities: what's in the db from the start */
  static async start(entities: object[] = []): Promise<TestApp> {
    try {
      return await TestApp.startWith(entities);
    } catch (error) {
      await rm(dataFolder, { recursive: true, force: true });
      throw error;
    }
  }

  private static async startWith(entities: object[]): Promise<TestApp> {
    for (const name of [
      'db',
      'static',
      'media',
      'requests-log',
      'recent-searches',
    ]) {
      await mkdir(join(dataFolder, name), { recursive: true });
    }
    Object.assign(process.env, {
      NODE_ENV: 'production',
      PORT: '0', // a free one
      LOG_FILE_REQUESTS_NAME: 'requests.log',
      RECENT_SEARCHES_LIMIT: '10',
      PATTERNS_TO_IGNORE: '[]',
      VIDEO_FILES_FOLDER: mediaFolder,
      TMDB_API_KEY: '', // nothing is looked up
    });

    const db = await createDatabase(
      join(dataFolder, 'db', process.env.DB_FILENAME),
    );
    await db.manager.save(entities);
    await db.destroy();

    return new TestApp(await runMain());
  }

  /** a request to it */
  http() {
    return request(this.app.getHttpServer());
  }

  /** a GET as the Kodi plugin makes it: the path of a menu item in the query */
  kodi(path: string, params: Record<string, string> = {}) {
    return this.http().get(
      '/api?' + new URLSearchParams({ action: 'query', path, ...params }),
    );
  }

  /** one of its services */
  get<T>(type: Type<T>): T {
    return this.app.get(type, { strict: false });
  }

  get db(): DataSource {
    return this.get(DataSource);
  }

  async getRequestLog(): Promise<string[]> {
    const log = await readFile(
      join(dataFolder, 'requests-log', process.env.LOG_FILE_REQUESTS_NAME),
      'utf8',
    );

    return log.trim().split('\n');
  }

  async close(): Promise<void> {
    // (not in @types/node 16) else an answer that never ends keeps jest running
    this.app.getHttpServer().closeAllConnections();
    await this.app.close();
    await rm(dataFolder, { recursive: true });
  }
}

/** main.ts exports nothing: the app is caught when it's created */
function runMain(): Promise<INestApplication> {
  const create = NestFactory.create.bind(NestFactory);
  const log = jest.spyOn(console, 'log').mockImplementation();
  // (no BACKUP_FOLDER)
  const warn = jest.spyOn(console, 'warn').mockImplementation();

  return new Promise<INestApplication>((resolve, reject) => {
    jest
      .spyOn(NestFactory, 'create')
      .mockImplementation(async (module: unknown) => {
        const app = await create(module, { logger: ['error', 'warn'] });
        app
          .getHttpServer()
          .once('listening', () => resolve(app))
          .once('error', reject);
        return app;
      });

    import('../src/main').catch(reject);
  }).finally(() => {
    log.mockRestore();
    warn.mockRestore();
  });
}
