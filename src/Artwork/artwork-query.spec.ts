import { addFiles, makeFile, makeTitle } from '../../test/entities';
import { TitleTypeEnum } from '../Shared/Enum/title-type.enum';
import {
  collectQueries,
  getMovieQuery,
  getShowQuery,
  getTitleQuery,
  normalizeTitle,
} from './artwork-query';

const { movie, show } = TitleTypeEnum;

describe('normalizeTitle', () => {
  it.each(['Ledo šalis', 'Ledo.Salis', ' ledo  salis!'])('%s', (title) => {
    expect(normalizeTitle(title)).toBe('ledo salis');
  });

  it('& is "and"', () => {
    expect(normalizeTitle('Law & Order')).toBe('law and order');
  });
});

describe('getMovieQuery', () => {
  const query = (path: string, listed: string) =>
    getMovieQuery(makeFile(1, path), makeTitle(1, listed, movie));

  it('looks up the title with its year', () => {
    expect(query('Some.Movie.2019.1080p.mkv', 'Some Movie')).toEqual({
      key: 'movie|some movie|2019',
      type: movie,
      queries: ['Some Movie'],
      year: 2019,
    });
  });

  it("looks up a pack's film, not the pack, without its number in it", () => {
    expect(
      query(
        '007 James Bond Collection/6.Casino.Royale.1967.mkv',
        '007 James Bond',
      ),
    ).toMatchObject({
      key: 'movie|casino royale|1967',
      queries: expect.arrayContaining(['Casino Royale', '6 Casino Royale']),
      year: 1967,
    });
  });

  it('a number that starts a loose film belongs to its name', () => {
    expect(query('21.Jump.Street.2012.mkv', '21 Jump Street').key).toBe(
      'movie|21 jump street|2012',
    );
  });

  it("uses the listed title (a rule's fix) when there's no year", () => {
    expect(query('Sme.Mvie.1080p.mkv', 'Some Movie')).toMatchObject({
      key: 'movie|some movie|',
      queries: ['Some Movie', 'Sme Mvie'],
      year: null,
    });
  });

  it('never looks up the franchise instead of the film', () => {
    expect(
      query('Indiana Jones and the Temple of Doom.mkv', 'Indiana Jones')
        .queries,
    ).toEqual(['Indiana Jones and the Temple of Doom']);
  });
});

describe('getShowQuery', () => {
  it('is by the listed title, the earliest year only a hint', () => {
    const files = [
      makeFile(1, 'Some.Show.2011.S02.1080p/a.mkv'),
      makeFile(2, 'Some.Show.2009.S01.1080p/a.mkv'),
      makeFile(3, 'Some.Show.1999.S01.1080p/a.mkv', { deleted: true }),
    ];
    expect(getShowQuery(makeTitle(1, 'Some Show'), files)).toEqual({
      key: 'show|some show|',
      type: show,
      queries: ['Some Show'],
      year: 2009,
    });
  });
});

describe('getTitleQuery', () => {
  it('of several films is the first one', () => {
    const files = [
      makeFile(1, 'Some.Pack/2.Second.Film.1964.mkv'),
      makeFile(2, 'Some.Pack/1.First.Film.1962.mkv'),
      makeFile(3, 'Some.Pack/0.Hidden.Film.1950.mkv', { hidden: true }),
    ];
    expect(getTitleQuery(makeTitle(1, 'Some Pack', movie), files).key).toBe(
      'movie|first film|1962',
    );
  });

  it('is null for a movie without listed files', () => {
    expect(getTitleQuery(makeTitle(1, 'Gone', movie), [])).toBeNull();
  });
});

describe('collectQueries', () => {
  it('is each film and each show once, without samples', () => {
    const files = [
      ...addFiles(makeTitle(1, 'Some Show'), [
        makeFile(1, 'Some.Show.S01E01.mkv'),
        makeFile(2, 'Some.Show.S01E02.mkv'),
      ]),
      ...addFiles(makeTitle(2, 'Some Movie', movie), [
        makeFile(3, 'Some.Movie.2019.720p.mkv'),
        makeFile(4, 'Some.Movie.2019.2160p.mkv'),
        makeFile(5, 'Some.Movie.2021.sample.mkv'),
      ]),
    ];
    expect([...collectQueries(files).keys()].sort()).toEqual([
      'movie|some movie|2019',
      'show|some show|',
    ]);
  });
});
