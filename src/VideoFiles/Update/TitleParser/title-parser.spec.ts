import { cleanTitle, parseRelativePath } from './title-parser';

const parse = (relativePath: string) => {
  const { title, season, episode } = parseRelativePath(relativePath).info;
  return { title, season, episode };
};
const movie = (title: string) => ({
  title,
  season: undefined,
  episode: undefined,
});

describe('parseRelativePath', () => {
  describe('episodes', () => {
    it.each([
      ['Some.Show.S02E05.1080p.WEB.H264-GRP.mkv', 'Some Show', 2, 5],
      ['Some Show - 1x02 - The Pilot.avi', 'Some Show', 1, 2],
      ['some.show.s10e11.720p.mkv', 'some show', 10, 11],
      // the release folder names the show, the file the episode
      [
        'Some.Show.S01.1080p.BluRay.x265-GRP/Some.Show.S01E03.1080p.BluRay.x265-GRP.mkv',
        'Some Show',
        1,
        3,
      ],
      // the deepest folder or file with a season has the right one
      [
        'Some.Show.S01-S03.1080p/Season 2/Some.Show.S02E01.mkv',
        'Some Show',
        2,
        1,
      ],
      ['Some Show/Season 3/04.mkv', 'Some Show', 3, undefined],
      ['Some Show 2 sezonas/Some.Show.S02E07.mkv', 'Some Show', 2, 7],
    ])('%s', (path, title, season, episode) => {
      expect(parse(path)).toEqual({ title, season, episode });
    });
  });

  describe('specials are season 0', () => {
    it.each([
      ['Some.Show.S00E05.Making.Of.1080p.mkv', 0, 5],
      ['The.Expanse.S06E04SP04.One.Ship.1080p.mkv', 0, 4],
      // extras have no episode number of their own…
      ['Some.Show.S01.1080p/Featurettes/Some.Show.S01E01.Set.Tour.mkv', 0],
      ['Some.Show.S01.1080p/Behind the Scenes/Set Tour.mkv', 0],
      // …unless they're numbered as specials
      ['Some.Show.S01.1080p/Specials/Some.Show.S00E02.mkv', 0, 2],
    ])('%s', (path, season, episode = undefined) => {
      expect(parse(path)).toMatchObject({ season, episode });
    });

    it("a movie's extras stay the movie's", () => {
      expect(
        parse('Some.Movie.2019.1080p.BluRay.x264-GRP/Extras/Set Tour.mkv'),
      ).toEqual(movie('Some Movie'));
    });
  });

  describe('movies', () => {
    it.each([
      ['Some.Movie.2019.1080p.BluRay.x264-GRP.mkv', 'Some Movie'],
      ['Some.Movie.2019.1080p.BluRay.x264-GRP/movie.mkv', 'Some Movie'],
      // season numbers only as "S01" or "1x02" of their own
      ['Se7en.1995.1080p.BluRay.mkv', 'Se7en'],
      ['Puss.in.boots720p.mkv', 'Puss in boots'],
      ['Some.Movie.2011.2xLT.EN.mkv', 'Some Movie'],
      // "avi" in a word isn't the container
      ['the.aviator.2004.1080p.mkv', 'the aviator'],
      // a hyphen in a word isn't the release group
      ['Spider-Man No Way Home.mp4', 'Spider-Man No Way Home'],
      // the parts of a series are one title
      ['Shrek.2.2004.1080p.mkv', 'Shrek'],
      ['Hitman.Agent.47.2015.1080p.mkv', 'Hitman Agent 47'],
    ])('%s', (path, title) => {
      expect(parse(path)).toEqual(movie(title));
    });
  });

  it('"avi" in a show\'s name isn\'t the container', () => {
    expect(parse('wandavision.s01e01.1080p.web.mkv')).toEqual({
      title: 'wandavision',
      season: 1,
      episode: 1,
    });
  });

  it("an episode whose own title is longer than the folder's is that show's", () => {
    const folder = 'Project_RUNWAY_10_SEASONS/';
    expect(
      parse(folder + 'Project.Runway.All.Stars.S01E02.mkv').title.toLowerCase(),
    ).toBe('project runway all stars');
    expect(
      parse(folder + 'Project.Runway.S01E02.mkv').title.toLowerCase(),
    ).toBe('project runway');
  });

  it('keeps what was found in each folder and the file', () => {
    const { infos } = parseRelativePath(
      'Some.Pack.1962-1969/2.Second.Film.1964.mkv',
    );
    expect(infos).toHaveLength(2);
    expect(infos[1]).toMatchObject({ year: 1964 });
  });
});

describe('cleanTitle', () => {
  it.each([
    ['Boston Legal Complete', 'Boston Legal'],
    ['Some Show The Complete Series', 'Some Show'],
    ['Some Film Trilogy', 'Some Film'],
    ['Some Film Boxset Collection', 'Some Film'],
    ['Some Film NORDiC', 'Some Film'],
    ['Some Show 10 Seasons', 'Some Show'],
    ['Some Film 1-3', 'Some Film'],
    ['Fight Or Flight.', 'Fight Or Flight'],
    ['Some Film -', 'Some Film'],
    ['  Some   Film ', 'Some Film'],
    ['Don t Look Up', "Don't Look Up"],
    // nothing but junk: that's the name
    ['The Collection', 'The Collection'],
    ['Complete', 'Complete'],
    ['9', '9'],
    ['That...', 'That...'],
  ])('%s → %s', (title, clean) => {
    expect(cleanTitle(title)).toBe(clean);
  });
});
