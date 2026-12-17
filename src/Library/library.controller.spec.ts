import { TestApp } from '../../test/app';
import {
  addFiles,
  makeArtwork,
  makeFile,
  makeTitle,
} from '../../test/entities';
import { ArtworkService } from '../Artwork/artwork.service';
import { TmdbClient } from '../Artwork/tmdb.client';
import { FileEntity } from '../Shared/Entity/file.entity';
import { TitleTypeEnum } from '../Shared/Enum/title-type.enum';
import { TitleRuleKind } from '../VideoFiles/TitleRules/title-rule';
import { VideoFilesFacade } from '../VideoFiles/video-files.facade';

const CHAPTERS = JSON.stringify([
  { start: 0, end: 60, title: 'Chapter 1' },
  { start: 60, end: 2430, title: 'Chapter 2' },
  { start: 2430, end: 2700, title: 'Chapter 3' },
]);

describe('/library', () => {
  let app: TestApp;

  beforeAll(async () => {
    const show = makeTitle(1, 'Show');
    const film = makeTitle(2, 'Film', TitleTypeEnum.movie);
    app = await TestApp.start([
      show,
      film,
      ...addFiles(show, [
        makeFile(1, 'Show.S01/Show.S01E01.mkv', { chapters: CHAPTERS }),
        makeFile(2, 'Show.S01/Show.S01E02.mkv', { chapters: CHAPTERS }),
      ]),
      ...addFiles(film, [makeFile(3, 'Film.2001/Film.2001.mkv')]),
      makeArtwork('movie|film|2001', { id: 5, fetchedAt: 1 }),
    ]);
  });

  afterEach(() => jest.restoreAllMocks());
  afterAll(() => app.close());

  const post = async (path: string, body?: unknown) =>
    (
      await app
        .http()
        .post('/library/' + path)
        .send(body as object)
    ).body;

  const getData = async () =>
    (await app.http().get('/library/data').expect(200)).body;

  const getFile = (id: number) =>
    app.db.getRepository(FileEntity).findOneBy({ id });

  it('the page', async () => {
    const { headers, text } = await app.http().get('/library').expect(200);
    expect(headers['content-type']).toMatch(/^text\/html/);
    expect(text).toContain('<title>Library</title>');
    expect(text).toContain('</html>');
  });

  it('/aliases is its Rules tab now', async () => {
    const { headers } = await app.http().get('/aliases').expect(302);
    expect(headers.location).toBe('/library#rules');
  });

  it('data', async () => {
    const { titles, files, rules, artwork } = await getData();
    expect(titles).toEqual([
      expect.objectContaining({ id: 1, title: 'Show', type: 'show' }),
      expect.objectContaining({
        id: 2,
        title: 'Film',
        type: 'movie',
        artwork: ['movie|film|2001'],
      }),
    ]);
    expect(files).toHaveLength(3);
    expect(files[1]).toEqual({
      id: 2,
      titleId: 1,
      path: 'Show.S01/Show.S01E02.mkv',
      season: 1,
      episode: 2,
      hidden: false,
      chapters: 3,
      marks: [],
    });
    expect(rules).toEqual([]);
    expect(artwork['movie|film|2001']).toMatchObject({ id: 5, tmdbId: null });
  });

  it('a rule renames a title right away, deleting it undoes that', async () => {
    const titleOf = async (id: number) => {
      const { titles, files } = await getData();
      const { titleId } = files.find((file) => file.id === id);
      return titles.find((title) => title.id === titleId).title;
    };

    const { rules, changed } = await post('rules', {
      kind: TitleRuleKind.title,
      match: 'Film',
      type: 'movie',
      title: 'Better film',
    });
    expect(changed).toBe(1);
    expect(rules).toHaveLength(1);
    expect(await titleOf(3)).toBe('Better film');

    const { body } = await app
      .http()
      .delete('/library/rules/' + rules[0].id)
      .expect(200);
    expect(body).toEqual({ rules: [], changed: 1 });
    expect(await titleOf(3)).toBe('Film');
  });

  it('hides and shows files', async () => {
    const hide = { fileIds: [1, 2], hidden: true };
    expect(await post('hidden', hide)).toEqual({ changed: 2 });
    expect((await getFile(1)).hidden).toBe(true);
    const show = { fileIds: [1, 2], hidden: false };
    expect(await post('hidden', show)).toEqual({ changed: 2 });
    expect((await getFile(1)).hidden).toBe(false);
  });

  it('"It\'s fine" on a check', async () => {
    const checksOf = async () =>
      (await getData()).titles.find((title) => title.id === 2).checks;
    const [check] = await checksOf();
    expect(check.fine).toBe(false); // nothing found on TMDB
    await post('checks', { id: check.id, fine: true });
    expect((await checksOf())[0]).toEqual({ ...check, fine: true });
    await post('checks', { id: check.id, fine: false });
    expect(await checksOf()).toEqual([check]);
  });

  it('re-parse', async () => {
    expect(await post('reparse')).toEqual({ changed: 0 });
  });

  it('reading chapters: started by a POST, followed by GETs', async () => {
    const reading = { running: true, left: 2, read: 0, failed: 0 };
    const read = jest
      .spyOn(app.get(VideoFilesFacade), 'readChapters')
      .mockResolvedValue(reading);
    const { body } = await app.http().get('/library/chapters').expect(200);
    expect(body).toMatchObject({ running: false, left: 1 });
    expect(read).not.toHaveBeenCalled();
    expect(await post('chapters')).toEqual(reading);
    expect(read).toHaveBeenCalled();
  });

  it('chapter roles: a preview, then set', async () => {
    const body = { fileIds: [1, 2], roles: { credits: -1 } };
    const { files } = await post('chapter-roles/preview', body);
    expect(files[0]).toMatchObject({
      id: 1,
      duration: 2700,
      markers: { skip: [], creditsAt: 2430 },
    });
    expect((await getFile(1)).chapterRoles).toBeNull();

    expect(await post('chapter-roles', body)).toEqual({ changed: 2 });
    expect(JSON.parse((await getFile(1)).chapterRoles)).toEqual({
      credits: -1,
    });
    const names = { fileIds: [1, 2], roles: null };
    expect(await post('chapter-roles', names)).toEqual({ changed: 2 });
  });

  describe('artwork', () => {
    it('picked by hand, or none', async () => {
      const getDetails = jest
        .spyOn(app.get(TmdbClient), 'getDetails')
        .mockResolvedValue({
          id: 603,
          title: 'Film',
          year: 2001,
          poster: '/film.jpg',
          backdrop: null,
        } as any);
      const tmdb = 'https://www.themoviedb.org/movie/603-film';
      expect(await post('artwork/5', { tmdb })).toMatchObject({
        id: 5,
        tmdbId: 603,
        poster: 'https://image.tmdb.org/t/p/w154/film.jpg',
        link: 'https://www.themoviedb.org/movie/603',
        manual: true,
      });
      expect(getDetails).toHaveBeenCalledWith('movie', 603);

      const none = await post('artwork/5', { tmdb: null });
      expect(none).toMatchObject({ id: 5, tmdbId: null, manual: true });
    });

    it('searched again: one, or all (not an id)', async () => {
      const service = app.get(ArtworkService);
      const reset = jest.spyOn(service, 'resetMatch').mockResolvedValue();
      const refetch = jest.spyOn(service, 'refetch').mockResolvedValue();
      expect(await post('artwork/5/auto')).toEqual({});
      expect(reset).toHaveBeenCalledWith(5);
      expect(refetch).not.toHaveBeenCalled();
      expect(await post('artwork/refetch')).toEqual({});
      expect(refetch).toHaveBeenCalled();
    });

    it.each([
      ['99', '404: artwork #99 not found'],
      ['nope', '400: Validation failed'],
    ])('%s', async (id, message) => {
      const { notification } = await post('artwork/' + id, { tmdb: null });
      expect(notification).toContain(message);
    });
  });

  // a body is parsed only when there is one
  it.each([
    ['rules', 'unknown rule kind'],
    ['hidden', 'fileIds (numbers) and hidden (boolean)'],
    ['checks', "a check's id and fine (boolean)"],
    ['chapter-roles', 'fileIds (numbers) and roles'],
    ['chapter-roles/preview', 'fileIds (numbers) and roles'],
  ])('POST %s without a body', async (path, message) => {
    const { body } = await app
      .http()
      .post('/library/' + path)
      .expect(200);
    expect(body.notification).toContain('400: ' + message);
  });

  it('POST: 201', async () => {
    const body = { fileIds: [], hidden: true };
    await app.http().post('/library/hidden').send(body).expect(201);
  });
});
