import { addFiles, makeFile, makeTitle } from '../../../test/entities';
import { FileEntity } from '../../Shared/Entity/file.entity';
import { TitleTypeEnum } from '../../Shared/Enum/title-type.enum';
import { getRecentAdditions } from './recent-additions';

const HOUR = 60 * 60 * 1000;
const DAY_1 = Date.UTC(2026, 0, 1);

/** a title's files: [id, path, hours after DAY_1 or null] */
function makeFiles(
  titleId: number,
  type: TitleTypeEnum,
  files: [number, string, (number | null)?][],
): FileEntity[] {
  return addFiles(
    makeTitle(titleId, 'Title ' + titleId, type),
    files.map(([id, path, hours = 0]) =>
      makeFile(id, path, {
        addedAt: hours === null ? null : DAY_1 + hours * HOUR,
      }),
    ),
  );
}
const makeShow = (
  titleId: number,
  files: [number, string, (number | null)?][],
) => makeFiles(titleId, TitleTypeEnum.show, files);
const makeMovie = (
  titleId: number,
  files: [number, string, (number | null)?][],
) => makeFiles(titleId, TitleTypeEnum.movie, files);

const ids = (files: FileEntity[]) =>
  files.map((file) => file.id).sort((a, b) => a - b);
const titleIds = (files: FileEntity[], watched: number[] = [], limit = 30) =>
  getRecentAdditions(files, limit, (file) => watched.includes(file.id)).map(
    (addition) => addition.title.id,
  );

describe('getRecentAdditions', () => {
  it('is one per title, newest first, up to the limit', () => {
    const files = [
      ...makeMovie(1, [
        [1, 'A.2001.mkv'],
        [9, 'A.2001.2160p.mkv', 99],
      ]),
      ...makeMovie(2, [[2, 'B.2002.mkv']]),
      ...makeMovie(3, [[3, 'C.2003.mkv']]),
    ];
    expect(titleIds(files)).toEqual([1, 3, 2]);
    expect(titleIds(files, [], 2)).toEqual([1, 3]);
  });

  it('leaves samples out', () => {
    expect(titleIds(makeMovie(1, [[1, 'A.2001.sample.mkv']]))).toEqual([]);
  });

  it('files up to 12 h apart were added together', () => {
    const [addition] = getRecentAdditions(
      makeShow(1, [
        [1, 'S.S01E01.mkv', 0],
        [2, 'S.S01E02.mkv', 13],
        [3, 'S.S01E03.mkv', 25],
      ]),
      30,
    );
    expect(ids(addition.added)).toEqual([2, 3]);
    expect(addition).toMatchObject({
      isNewTitle: false,
      seasons: [1],
      newSeasons: [],
      newEpisodes: 2,
      addedAt: DAY_1 + 25 * HOUR,
    });
  });

  it('files without a date go by how far apart their ids are', () => {
    const [addition] = getRecentAdditions(
      makeShow(1, [
        [1, 'S.S01E01.mkv', null],
        [52, 'S.S02E01.mkv', null],
        [102, 'S.S02E02.mkv', null],
      ]),
      30,
    );
    expect(ids(addition.added)).toEqual([52, 102]);
    expect(addition).toMatchObject({ newSeasons: [2], addedAt: null });
  });

  it('a new release of an episode is no new episode', () => {
    const [addition] = getRecentAdditions(
      makeShow(1, [
        [1, 'S.S01E01.720p.mkv'],
        [2, 'S.S01E01.2160p.mkv', 99],
        [3, 'S.S01E02.2160p.mkv', 99],
      ]),
      30,
    );
    expect(addition.newEpisodes).toBe(1);
  });

  it('a title with nothing before is new', () => {
    const [addition] = getRecentAdditions(
      makeShow(1, [
        [1, 'S.S02E01.mkv'],
        [2, 'S.S01E01.mkv'],
      ]),
      30,
    );
    expect(addition).toMatchObject({
      isNewTitle: true,
      seasons: [1, 2],
      newSeasons: [1, 2],
    });
  });

  describe('leaves out what was watched', () => {
    it('and older ones fill the list', () => {
      const files = [
        ...makeMovie(1, [[1, 'A.2001.mkv']]),
        ...makeMovie(2, [[2, 'B.2002.mkv']]),
      ];
      expect(titleIds(files, [2], 1)).toEqual([1]);
    });

    it('a new release of a watched film too', () => {
      const files = makeMovie(1, [
        [1, 'A.2001.720p.mkv'],
        [2, 'A.2001.2160p.mkv', 99],
      ]);
      expect(titleIds(files, [1])).toEqual([]);
    });

    it("but not another film of a watched one's franchise", () => {
      const files = makeMovie(1, [
        [1, 'Pack/A.First.2001.mkv'],
        [2, 'Pack/A.Second.2004.mkv', 99],
      ]);
      expect(titleIds(files, [1])).toEqual([1]);
      expect(titleIds(files, [2])).toEqual([]);
    });

    it('a season when all of its episodes are, in any release', () => {
      const files = makeShow(1, [
        // not watched, but another season doesn't matter
        [1, 'S.S01E01.mkv'],
        [2, 'A/S.S02E01.mkv', 50],
        [3, 'A/S.S02E02.mkv', 50],
        [4, 'B/S.S02E02.mkv', 99],
      ]);
      expect(titleIds(files, [3])).toEqual([1]);
      expect(titleIds(files, [2, 3])).toEqual([]);
    });

    it("a season's specials only count when nothing else was added", () => {
      const season: [number, string][] = [
        [1, 'S.S01E01.mkv'],
        [2, 'S.S00E01.mkv'],
      ];
      expect(titleIds(makeShow(1, season), [1])).toEqual([]);
      expect(titleIds(makeShow(1, [season[1]]), [1])).toEqual([1]);
    });
  });
});
