import { mkdir, readdir, readFile, rm, truncate, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { createDatabase } from '../../test/database';
import { makeFile, makeTitle } from '../../test/entities';
import { configService } from '../config/config.service';
import { FileEntity } from '../Shared/Entity/file.entity';
import { BackupService } from './backup.service';
import { backUpBeforeMigrations } from './before-migrations';

const HOUR_MS = 60 * 60 * 1000;
const dataRoot = process.env.DATA_ROOT;
const dbFolder = join(dataRoot, 'db');
const database = configService.getPaths().getDbPath();

describe('backups', () => {
  let db: DataSource;
  let backupFolder: string;
  let service: BackupService;
  let log: jest.SpyInstance;
  let warn: jest.SpyInstance;
  let error: jest.SpyInstance;

  beforeEach(async () => {
    jest.useFakeTimers({
      now: new Date('2026-12-17T12:00:00Z'),
      // only the clock and the hourly check
      doNotFake: [
        'hrtime',
        'nextTick',
        'performance',
        'queueMicrotask',
        'setImmediate',
        'clearImmediate',
        'setTimeout',
        'clearTimeout',
      ],
    });
    log = jest.spyOn(console, 'log').mockImplementation();
    warn = jest.spyOn(console, 'warn').mockImplementation();
    error = jest.spyOn(console, 'error').mockImplementation();

    await mkdir(dbFolder, { recursive: true });
    backupFolder = join(dataRoot, 'backups');
    process.env.BACKUP_FOLDER = backupFolder;
    db = await createDatabase(database);
    await writeFile(join(dbFolder, 'title-rules.json'), '[{"id":1}]');
    service = new BackupService();
  });

  afterEach(async () => {
    service.onModuleDestroy();
    await db.destroy();
    delete process.env.BACKUP_FOLDER;
    await rm(dataRoot, { recursive: true });
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  const addFile = (id: number) =>
    db.manager.save([makeTitle(id, `Show ${id}`), makeFile(id, `${id}.mkv`)]);
  const countFiles = async (backup: string) => {
    const copy = await new DataSource({
      type: 'sqlite',
      database: join(backupFolder, backup, process.env.DB_FILENAME),
      entities: db.options.entities,
    }).initialize();
    const count = await copy.manager.count(FileEntity);
    await copy.destroy();

    return count;
  };
  const getBackups = async () => (await readdir(backupFolder)).sort();
  const messages = (spy: jest.SpyInstance) =>
    spy.mock.calls.map((args) => args.join(' ')).join('\n');
  const goTo = (time: string) => jest.setSystemTime(new Date(time));

  it('the db and the json files next to it, in a folder of the day', async () => {
    await addFile(1);
    await writeFile(join(dbFolder, 'other.txt'), '');
    await service.backUp();

    expect(await getBackups()).toEqual(['2026-12-17']);
    expect((await readdir(join(backupFolder, '2026-12-17'))).sort()).toEqual([
      'test.sqlite',
      'title-rules.json',
    ]);
    expect(await countFiles('2026-12-17')).toBe(1);
    expect(
      await readFile(
        join(backupFolder, '2026-12-17', 'title-rules.json'),
        'utf8',
      ),
    ).toBe('[{"id":1}]');
    expect(error).not.toHaveBeenCalled();
  });

  it('while the app is in a transaction: without what it has not saved yet', async () => {
    await addFile(1);
    await db.query('BEGIN');
    await db.query('DELETE FROM files');
    await service.backUp();
    await db.query('COMMIT');

    expect(await countFiles('2026-12-17')).toBe(1);
  });

  it('at the start, then by itself when a new day comes', async () => {
    const backUp = jest.spyOn(service, 'backUp');
    const wait = (hours: number) => {
      jest.advanceTimersByTime(hours * HOUR_MS);
      return Promise.all(backUp.mock.results.map(({ value }) => value));
    };
    service.onApplicationBootstrap();
    await wait(0);
    expect(await getBackups()).toEqual(['2026-12-17']);

    await addFile(1);
    await wait(11);
    expect(await getBackups()).toEqual(['2026-12-17']);

    await wait(1);
    expect(await getBackups()).toEqual(['2026-12-17', '2026-12-18']);
    expect(await countFiles('2026-12-18')).toBe(1);

    await addFile(2);
    await wait(24);
    expect(await getBackups()).toHaveLength(3);

    service.onModuleDestroy();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('leaves the disk alone for the rest of the day', async () => {
    await service.backUp();
    await rm(backupFolder, { recursive: true });
    goTo('2026-12-17T23:00:00Z');
    await service.backUp();

    expect(await readdir(dataRoot)).toEqual(['db']);
  });

  it('a restart on the same day makes no other one', async () => {
    await service.backUp();
    await addFile(1);
    await new BackupService().backUp();

    expect(await getBackups()).toEqual(['2026-12-17']);
    expect(await countFiles('2026-12-17')).toBe(0);
  });

  it('none when nothing changed', async () => {
    await addFile(1);
    await service.backUp();
    goTo('2026-12-18T12:00:00Z');
    await service.backUp();
    expect(await getBackups()).toEqual(['2026-12-17']);
    expect(messages(log)).toContain('nothing changed since 2026-12-17');

    // only a json file
    goTo('2026-12-19T12:00:00Z');
    await writeFile(join(dbFolder, 'title-rules.json'), '[{"id":2}]');
    await service.backUp();
    expect(await getBackups()).toEqual(['2026-12-17', '2026-12-19']);

    // a new one
    goTo('2026-12-20T12:00:00Z');
    await writeFile(join(dbFolder, 'title-checks.json'), '[]');
    await service.backUp();
    expect(await getBackups()).toHaveLength(3);

    // one less
    goTo('2026-12-21T12:00:00Z');
    await rm(join(dbFolder, 'title-checks.json'));
    await service.backUp();
    expect(await getBackups()).toHaveLength(4);
  });

  it('deletes the old ones, and nothing else', async () => {
    await mkdir(join(backupFolder, '2026-01-01 keep'), { recursive: true });
    for (let n = 1; n <= 12; n++) {
      goTo(`2026-12-${String(n).padStart(2, '0')}T12:00:00Z`);
      await addFile(n);
      await service.backUp();
    }

    expect(await getBackups()).toEqual([
      '2026-01-01 keep',
      // 1–3 are in the same week as 5 and 6; 6 is its Sunday
      ...['05', '06', '07', '08', '09', '10', '11', '12'].map(
        (n) => `2026-12-${n}`,
      ),
    ]);
    expect(messages(log)).toContain('deleted the old 2026-12-04');
  });

  describe('when something is wrong', () => {
    it('no BACKUP_FOLDER: a warning and no backups', async () => {
      process.env.BACKUP_FOLDER = '';
      service.onApplicationBootstrap();

      expect(messages(warn)).toContain('NOT backed up');
      expect(jest.getTimerCount()).toBe(0);
      expect(await readdir(dataRoot)).toEqual(['db']);
    });

    it("the disk isn't there: logged, tried again an hour later", async () => {
      process.env.BACKUP_FOLDER = join(dataRoot, 'disk', 'backups');
      backupFolder = process.env.BACKUP_FOLDER;
      service.onApplicationBootstrap();
      await service.backUp();
      expect(messages(error)).toContain('backup failed: Error: ENOENT');
      expect(await readdir(dataRoot)).toEqual(['db']);

      await mkdir(join(dataRoot, 'disk'));
      jest.advanceTimersByTime(HOUR_MS);
      await service.backUp();
      expect(await getBackups()).toEqual(['2026-12-17']);
    });

    it('on the same disk as the db: a warning, but a backup', async () => {
      await service.backUp();

      expect(messages(warn)).toContain('is on the same disk as');
      expect(await getBackups()).toEqual(['2026-12-17']);
    });

    it('one that was cut off is not taken for a backup', async () => {
      await mkdir(join(backupFolder, '.unfinished'), { recursive: true });
      await writeFile(join(backupFolder, '.unfinished', 'old.json'), '');
      await service.backUp();

      expect(await getBackups()).toEqual(['2026-12-17']);
      expect(await readdir(join(backupFolder, '2026-12-17'))).not.toContain(
        'old.json',
      );
    });

    it("the last backup can't be read: a new one anyway", async () => {
      await service.backUp();
      const damaged = join(backupFolder, '2026-12-17', 'title-rules.json');
      await rm(damaged);
      await mkdir(damaged);
      goTo('2026-12-18T12:00:00Z');
      await service.backUp();

      expect(messages(warn)).toContain("can't read");
      expect(await getBackups()).toEqual(['2026-12-17', '2026-12-18']);
    });

    it('a damaged db: the old backups stay', async () => {
      await addFile(1);
      await service.backUp();
      await db.destroy();
      await truncate(database, 5000);
      goTo('2026-12-18T12:00:00Z');
      await service.backUp();
      await rm(database);
      db = await createDatabase(database);

      expect(messages(error)).toContain('backup failed:');
      expect(await getBackups()).toEqual(['2026-12-17']);
      expect(await countFiles('2026-12-17')).toBe(1);
    });

    it('leaves nothing in the temporary folder', async () => {
      const getLeft = async () =>
        (await readdir(tmpdir())).filter((name) =>
          name.startsWith('kodi-api-server-backup-'),
        );
      const before = await getLeft();
      await service.backUp();
      goTo('2026-12-18T12:00:00Z');
      process.env.BACKUP_FOLDER = join(dataRoot, 'disk', 'backups');
      await service.backUp();

      expect(await getLeft()).toEqual(before);
    });
  });

  describe('before the migrations', () => {
    const undoLastMigration = () => db.undoLastMigration();

    it('when there are new ones: the db as it was', async () => {
      await addFile(1);
      await undoLastMigration();
      await backUpBeforeMigrations();

      const [name] = await getBackups();
      expect(name).toBe('2026-12-17_12-00-00_before-migration');
      expect(await countFiles(name)).toBe(1);
      // the daily one is still made, after them
      await service.backUp();
      expect(await getBackups()).toEqual(['2026-12-17', name]);
    });

    it('none when there are no new ones', async () => {
      await backUpBeforeMigrations();

      expect(await readdir(dataRoot)).toEqual(['db']);
    });

    it('none of a db that is not there yet', async () => {
      await db.destroy();
      await rm(database);
      await backUpBeforeMigrations();
      expect(await readdir(dbFolder)).toEqual(['title-rules.json']);

      db = await createDatabase(database);
    });

    it('a failure is only logged', async () => {
      await undoLastMigration();
      process.env.BACKUP_FOLDER = join(dataRoot, 'disk', 'backups');
      await expect(backUpBeforeMigrations()).resolves.toBeUndefined();

      expect(messages(error)).toContain('before the migrations failed');
    });

    it('no BACKUP_FOLDER: nothing', async () => {
      await undoLastMigration();
      delete process.env.BACKUP_FOLDER;
      await backUpBeforeMigrations();

      expect(await readdir(dataRoot)).toEqual(['db']);
      expect(error).not.toHaveBeenCalled();
    });
  });
});
