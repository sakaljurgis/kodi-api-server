import {
  Injectable,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { configService } from '../config/config.service';
import { logFailure } from '../Shared/Util/in-background';
import { makeDailyBackup } from './backup';
import { getDailyName } from './backup-history';

const CHECK_EVERY_MS = 60 * 60 * 1000;

/**
 * A backup of the db folder every day, in BACKUP_FOLDER (see backup-history.ts
 * for how many are kept). The one before a migration: before-migrations.ts.
 */
@Injectable()
export class BackupService implements OnApplicationBootstrap, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<void> | null = null;
  private doneOn: string | null = null;

  onApplicationBootstrap() {
    if (!configService.getPaths().getBackupFolder()) {
      console.warn('backup: no BACKUP_FOLDER, the database is NOT backed up');
      return;
    }

    this.timer = setInterval(() => this.backUp(), CHECK_EVERY_MS);
    this.backUp();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  /**
   * Once a day, a failed one is tried again an hour later; never fails. The
   * backup disk is left alone (asleep) the rest of the day.
   */
  backUp(): Promise<void> {
    const now = new Date();
    const today = getDailyName(now);
    if (this.doneOn === today) {
      return Promise.resolve();
    }

    this.running ??= makeDailyBackup(
      configService.getPaths().getDbPath(),
      configService.getPaths().getBackupFolder(),
      now,
    )
      .then(() => {
        this.doneOn = today;
      })
      .catch((error) => logFailure('backup', error))
      .finally(() => {
        this.running = null;
      });

    return this.running;
  }
}
