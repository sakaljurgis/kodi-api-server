import { existsSync } from 'fs';
import { configService } from '../config/config.service';
import dataSource from '../config/type-orm-migrations.config';
import { logFailure } from '../Shared/Util/in-background';
import { makeBackupBeforeMigration } from './backup';

/**
 * start.sh runs it before the migrations: a backup if there are any to run.
 * A failure is only logged: without the backup disk the server still starts.
 */
export async function backUpBeforeMigrations(): Promise<void> {
  const database = configService.getPaths().getDbPath();
  const backupFolder = configService.getPaths().getBackupFolder();
  // (the app warns when there's no folder)
  if (!backupFolder || !existsSync(database)) {
    return;
  }

  try {
    if (await hasNewMigrations()) {
      await makeBackupBeforeMigration(database, backupFolder);
    }
  } catch (error) {
    logFailure('backup before the migrations', error);
  }
}

async function hasNewMigrations(): Promise<boolean> {
  await dataSource.initialize();
  try {
    return await dataSource.showMigrations();
  } finally {
    await dataSource.destroy();
  }
}

if (require.main === module) {
  backUpBeforeMigrations();
}
