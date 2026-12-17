import {
  getBeforeMigrationName,
  getDailyName,
  getExpiredBackups,
} from './backup-history';

const DAY_MS = 24 * 60 * 60 * 1000;
const day = (date: string, plus = 0) =>
  getDailyName(new Date(new Date(date).getTime() + plus * DAY_MS));

/** what's left when a backup is made on each of these days, newest first */
const keep = (days: string[]) => {
  let names: string[] = [];
  for (const name of days) {
    names.push(name);
    const expired = getExpiredBackups(names);
    names = names.filter((other) => !expired.includes(other));
  }

  return names.reverse();
};

describe('which backups are kept', () => {
  it('used every day: the last 8 days, then the Sundays of 8 weeks in all', () => {
    // 120 days up to a Thursday
    const days = [...Array(120).keys()].map((n) => day('2026-12-17', n - 119));

    expect(keep(days)).toEqual([
      '2026-12-17',
      '2026-12-16',
      '2026-12-15',
      '2026-12-14',
      '2026-12-13', // Sunday
      '2026-12-12',
      '2026-12-11',
      '2026-12-10',
      '2026-12-06',
      '2026-11-29',
      '2026-11-22',
      '2026-11-15',
      '2026-11-08',
      '2026-11-01',
    ]);
  });

  it('a break does not push out the old ones', () => {
    const before = [...Array(60).keys()].map((n) => day('2026-07-01', n));
    const left = keep(before);

    // half a year later
    expect(keep([...before, '2027-02-20'])).toEqual([
      '2027-02-20',
      // one day and one week less
      ...left.filter((name) => !['2026-08-22', '2026-07-12'].includes(name)),
    ]);
  });

  it('used once in a while: the last 8', () => {
    const days = [...Array(12).keys()].map((n) => day('2026-01-05', n * 20));

    expect(keep(days)).toEqual(days.slice(-8).reverse());
  });

  it('a week starts on Monday, also over the new year', () => {
    const days = [
      '2026-12-27', // Sunday
      '2026-12-28',
      '2026-12-31',
      '2027-01-03', // Sunday, the same week
      ...[...Array(8).keys()].map((n) => day('2027-01-04', n)),
    ];

    expect(getExpiredBackups(days)).toEqual(['2026-12-31', '2026-12-28']);
  });

  it('before migrations: the last 3, apart from the daily ones', () => {
    const names = [1, 2, 3, 4, 5].map((n) =>
      getBeforeMigrationName(new Date(`2026-0${n}-01T10:43:07.123Z`)),
    );
    expect(names[0]).toBe('2026-01-01_10-43-07_before-migration');

    expect(getExpiredBackups([...names, '2025-01-01'])).toEqual([
      names[1],
      names[0],
    ]);
  });

  it("never anything that isn't a backup of ours", () => {
    const days = [...Array(100).keys()].map((n) => day('2026-01-01', n));
    const others = ['.unfinished', 'Film.2001', '2026-01-01 keep', '2026-01'];

    expect(
      getExpiredBackups([...others, ...days]).filter((name) =>
        others.includes(name),
      ),
    ).toEqual([]);
  });
});
