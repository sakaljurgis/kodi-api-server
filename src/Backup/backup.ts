import {
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from 'fs/promises';
import { tmpdir } from 'os';
import { basename, dirname, join } from 'path';
import { OPEN_READONLY } from 'sqlite3';
import { DataSource } from 'typeorm';
import {
  getBeforeMigrationName,
  getDailyBackups,
  getDailyName,
  getExpiredBackups,
} from './backup-history';

/** Today's backup, unless it's there or nothing changed since the last one. */
export async function makeDailyBackup(
  database: string,
  backupFolder: string,
  now = new Date(),
): Promise<void> {
  await prepareBackupFolder(database, backupFolder);
  const [last] = getDailyBackups(await readdir(backupFolder));
  const name = getDailyName(now);
  if (last === name) {
    return;
  }

  await withCopy(database, async (copy) => {
    if (last && (await isSame(copy, join(backupFolder, last)))) {
      console.log(`backup: nothing changed since ${last}`);
      return;
    }
    await store(copy, backupFolder, name);
  });
}

export async function makeBackupBeforeMigration(
  database: string,
  backupFolder: string,
  now = new Date(),
): Promise<void> {
  await prepareBackupFolder(database, backupFolder);
  await withCopy(database, (copy) =>
    store(copy, backupFolder, getBeforeMigrationName(now)),
  );
}

async function prepareBackupFolder(
  database: string,
  backupFolder: string,
): Promise<void> {
  // only the folder itself: without the one it's in the disk isn't there
  // (or isn't a volume of the container)
  await mkdir(backupFolder).catch((error) => {
    if (error.code !== 'EEXIST') {
      throw error;
    }
  });

  const { dev } = await stat(backupFolder);
  for (const path of ['/', dirname(database)]) {
    if ((await stat(path)).dev === dev) {
      console.warn(
        `backup: ${backupFolder} is on the same disk as ${path}, is the backup disk mounted?`,
      );
      return;
    }
  }
}

/**
 * The db and the json files next to it, copied to a temporary folder. Not
 * straight to the backup disk: the db can't be written to while it's copied
 * (~50 ms here), and a disk that was asleep takes seconds.
 */
async function withCopy(
  database: string,
  use: (folder: string) => Promise<void>,
): Promise<void> {
  const folder = await mkdtemp(join(tmpdir(), 'kodi-api-server-backup-'));
  try {
    // its own connection: the app's may be in a transaction
    const db = await new DataSource({
      type: 'sqlite',
      database,
      flags: OPEN_READONLY,
    }).initialize();
    try {
      await db.query('VACUUM INTO ?', [join(folder, basename(database))]);
    } finally {
      await db.destroy();
    }

    for (const file of await readdir(dirname(database))) {
      if (file.endsWith('.json')) {
        await copyFile(join(dirname(database), file), join(folder, file));
      }
    }

    await use(folder);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

/** (the copy of a db that didn't change is the same to the byte) */
async function isSame(copy: string, backup: string): Promise<boolean> {
  try {
    const files = (await readdir(copy)).sort();
    if (files.join('/') !== (await readdir(backup)).sort().join('/')) {
      return false;
    }
    for (const file of files) {
      const [a, b] = await Promise.all([
        readFile(join(copy, file)),
        readFile(join(backup, file)),
      ]);
      if (!a.equals(b)) {
        return false;
      }
    }

    return true;
  } catch (error) {
    // a damaged backup must not stop the new ones
    console.warn(`backup: can't read ${backup}: ${error}`);
    return false;
  }
}

async function store(
  copy: string,
  backupFolder: string,
  name: string,
): Promise<void> {
  // it gets its name when it's complete
  const unfinished = join(backupFolder, '.unfinished');
  await rm(unfinished, { recursive: true, force: true });
  await mkdir(unfinished);
  for (const file of await readdir(copy)) {
    await writeFile(join(unfinished, file), await readFile(join(copy, file)), {
      flush: true,
    });
  }
  await rename(unfinished, join(backupFolder, name));
  console.log(`backup: saved ${join(backupFolder, name)}`);

  for (const expired of getExpiredBackups(await readdir(backupFolder))) {
    await rm(join(backupFolder, expired), { recursive: true });
    console.log(`backup: deleted the old ${expired}`);
  }
}
