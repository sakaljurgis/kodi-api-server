/**
 * A backup is a folder in BACKUP_FOLDER, named by its time in UTC: 2026-12-17,
 * or 2026-12-17_10-43-07_before-migration. Anything else there isn't ours.
 */
const DAILY = /^\d{4}-\d\d-\d\d$/;
const BEFORE_MIGRATION = /^\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d_before-migration$/;

const DAYS_KEPT = 8;
const WEEKS_KEPT = 8;
const BEFORE_MIGRATION_KEPT = 3;

export function getDailyName(now: Date): string {
  return now.toISOString().slice(0, 10);
}

export function getBeforeMigrationName(now: Date): string {
  const [day, time] = now.toISOString().slice(0, 19).split('T');

  return `${day}_${time.replace(/:/g, '-')}_before-migration`;
}

/** newest first */
export function getDailyBackups(names: string[]): string[] {
  return names
    .filter((name) => DAILY.test(name))
    .sort()
    .reverse();
}

/**
 * What to delete: all but the last 8 daily ones, the newest one of each of the
 * last 8 weeks and the last 3 made before a migration. Only days and weeks with
 * a backup count (there's none when nothing changed), so the old ones stay
 * while the app isn't used.
 */
export function getExpiredBackups(names: string[]): string[] {
  const daily = getDailyBackups(names);
  const weekly = new Map<string, string>();
  for (const name of daily) {
    const week = getMonday(name);
    if (!weekly.has(week)) {
      weekly.set(week, name);
    }
  }
  const beforeMigration = names
    .filter((name) => BEFORE_MIGRATION.test(name))
    .sort()
    .reverse();

  const kept = new Set([
    ...daily.slice(0, DAYS_KEPT),
    ...[...weekly.values()].slice(0, WEEKS_KEPT),
    ...beforeMigration.slice(0, BEFORE_MIGRATION_KEPT),
  ]);

  return [...daily, ...beforeMigration].filter((name) => !kept.has(name));
}

function getMonday(day: string): string {
  const date = new Date(day);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));

  return getDailyName(date);
}
