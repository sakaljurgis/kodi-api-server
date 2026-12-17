import { makeFile, names } from '../../../test/entities';
import {
  compareFiles,
  getEpisodeKey,
  getNextInOrder,
  getReleaseFolder,
  isSample,
} from './file-order';

describe('compareFiles', () => {
  it('orders by season, episode, then name with numbers as numbers', () => {
    const files = [
      makeFile(1, 'Show.S02E01.mkv'),
      makeFile(2, 'Show.S01E10.mkv'),
      makeFile(3, 'Show.S01E02.mkv'),
      makeFile(4, 'Show S01/Extra 10.mkv', { season: 1 }),
      makeFile(5, 'Show S01/Extra 9.mkv', { season: 1 }),
      makeFile(6, 'Show.S00E01.mkv'),
    ];
    expect(names(files.sort(compareFiles))).toEqual([
      'Show.S00E01.mkv',
      'Show.S01E02.mkv',
      'Show.S01E10.mkv',
      'Extra 9.mkv',
      'Extra 10.mkv',
      'Show.S02E01.mkv',
    ]);
  });
});

describe('getEpisodeKey', () => {
  it('is the same for releases of one episode only', () => {
    const [a, b, next] = [
      makeFile(1, 'A/Show.S01E01.720p.mkv'),
      makeFile(2, 'B/Show.S01E01.2160p.mkv'),
      makeFile(3, 'A/Show.S01E02.720p.mkv'),
    ].map(getEpisodeKey);
    expect(a).toBe(b);
    expect(a).not.toBe(next);
  });

  it('is its own for a file without an episode number', () => {
    expect(getEpisodeKey(makeFile(1, 'Show/Bonus.mkv'))).not.toBe(
      getEpisodeKey(makeFile(2, 'Show/Bonus.mkv')),
    );
  });
});

describe('isSample', () => {
  it('goes by the whole word', () => {
    expect(isSample(makeFile(1, 'Show/show.sample.mkv'))).toBe(true);
    expect(isSample(makeFile(1, 'Show/The.Sampler.mkv'))).toBe(false);
  });
});

describe('getReleaseFolder', () => {
  it('is the first folder, none for a loose file', () => {
    expect(getReleaseFolder('Show.S01/Season 1/a.mkv')).toBe('Show.S01');
    expect(getReleaseFolder('a.mkv')).toBeUndefined();
  });
});

describe('getNextInOrder', () => {
  const next = (paths: [string, number?][], after: string) => {
    const files = paths.map(([path, size], i) =>
      makeFile(i + 1, path, size ? { size } : {}),
    );
    const from = files.find((file) => file.relativePath === after);
    return (
      getNextInOrder([...files].sort(compareFiles), from)?.relativePath ?? null
    );
  };

  const season: [string][] = [
    ['S.S01E02.mkv'],
    ['S.S01E01.mkv'],
    ['S.S02E01.mkv'],
    ['S.S00E01.mkv'],
    ['S.S00E02.mkv'],
  ];

  it.each([
    ['the next episode', 'S.S01E01.mkv', 'S.S01E02.mkv'],
    ["after a season's last, the next season", 'S.S01E02.mkv', 'S.S02E01.mkv'],
    ['nothing after the last one', 'S.S02E01.mkv', null],
    ['after a special, the next special', 'S.S00E01.mkv', 'S.S00E02.mkv'],
    ['never from specials into episodes', 'S.S00E02.mkv', null],
  ])('%s', (_, after, expected) => {
    expect(next(season, after)).toBe(expected);
  });

  it('never from episodes into specials', () => {
    expect(next([['S.S01E01.mkv'], ['S.S00E01.mkv']], 'S.S01E01.mkv')).toBe(
      null,
    );
  });

  it('skips samples', () => {
    const files: [string][] = [
      ['R/S.S01E01.mkv'],
      ['R/S.S01E02.sample.mkv'],
      ['R/S.S01E03.mkv'],
    ];
    expect(next(files, 'R/S.S01E01.mkv')).toBe('R/S.S01E03.mkv');
  });

  it('stays in the release, though another one is bigger', () => {
    const files: [string, number][] = [
      ['Small/S.S01E01.mkv', 10],
      ['Big/S.S01E01.mkv', 90],
      ['Small/S.S01E02.mkv', 10],
      ['Big/S.S01E02.mkv', 90],
    ];
    expect(next(files, 'Small/S.S01E01.mkv')).toBe('Small/S.S01E02.mkv');
  });

  it("takes the biggest when the release doesn't have the episode", () => {
    const files: [string, number][] = [
      ['A/S.S01E01.mkv', 50],
      ['B/S.S01E02.mkv', 10],
      ['C/S.S01E02.mkv', 90],
      ['D/S.S01E02.mkv', 20],
    ];
    expect(next(files, 'A/S.S01E01.mkv')).toBe('C/S.S01E02.mkv');
  });
});
