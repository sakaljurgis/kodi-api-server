import { access, mkdir, writeFile } from 'fs/promises';
import { dirname, join } from 'path';
import { mediaFolder, TestApp } from '../../../test/app';
import {
  addFiles,
  makeArtwork,
  makeFile,
  makeState,
  makeTitle,
} from '../../../test/entities';
import { FileEntity } from '../../Shared/Entity/file.entity';
import { SubtitleEntity } from '../../Shared/Entity/subtitle.entity';
import { TorrentEntity } from '../../Shared/Entity/torrent.entity';
import { WatchStateEntity } from '../../Shared/Entity/watch-state.entity';
import { TitleTypeEnum } from '../../Shared/Enum/title-type.enum';
import { VideoFilesFacade } from '../../VideoFiles/video-files.facade';

const FHD = 'Show.S01.1080p.BluRay.x264-GRP';
const UHD = 'Show.S01.2160p.WEB-DL.x265-GRP';
const IMAGES = 'https://image.tmdb.org/t/p/';

/** noon three days ago */
const THREE_DAYS_AGO = new Date().setHours(-3 * 24 + 12, 0, 0, 0);

function makeLibrary(): object[] {
  const show = makeTitle(1, 'Show');
  const film = makeTitle(2, 'Film', TitleTypeEnum.movie);
  const other = makeTitle(3, 'Other', TitleTypeEnum.movie);
  const onlySample = makeTitle(4, 'Only a sample', TitleTypeEnum.movie);
  const torrent = Object.assign(new TorrentEntity(), {
    id: 7,
    magnet: 'magnet:?xt=urn:btih:0000',
    name: 'Other.2005',
    path: mediaFolder,
    stopped: true,
    progress: 1,
    size: 1000,
  });

  return [
    show,
    film,
    other,
    onlySample,
    torrent,
    ...addFiles(show, [
      // season 1 in two versions, season 2 in one, not in order
      makeFile(11, FHD + '/Show.S01E02.1080p.mkv'),
      makeFile(12, FHD + '/Show.S01E01.1080p.mkv'),
      makeFile(13, UHD + '/Show.S01E01.2160p.mkv'),
      makeFile(14, UHD + '/Show.S01E02.2160p.mkv'),
      makeFile(21, 'Show.S02.720p-GRP/Show.S02E10.mkv'),
      makeFile(22, 'Show.S02.720p-GRP/Show.S02E01.mkv', {
        chapters: JSON.stringify([
          { start: 0, end: 60, title: 'Intro' },
          { start: 60, end: 2430, title: 'Act 1' },
          { start: 2430, end: 2700, title: 'Credits' },
        ]),
      }),
      makeFile(23, 'Show.S02.720p-GRP/Sample/show.s02e01.sample.mkv'),
      makeFile(24, 'Show.S02.720p-GRP/Show.S02E02.mkv', { hidden: true }),
      makeFile(25, 'Show.S02.720p-GRP/Show.S02E03.mkv', { deleted: true }),
      makeFile(31, 'Show.S00.720p-GRP/Show.S00E01.mkv'),
    ]),
    ...addFiles(film, [
      makeFile(41, 'Film.2001.1080p/Film.2001.mkv', {
        path: join(mediaFolder, 'Film.2001.1080p/Film.2001.mkv'),
        addedAt: THREE_DAYS_AGO,
      }),
    ]),
    ...addFiles(other, [
      makeFile(51, 'Other.2005/Other.2005.mkv', { torrentId: 7 }),
    ]),
    ...addFiles(onlySample, [
      makeFile(61, 'Only.a.sample.2010/sample/only.a.sample.mkv'),
    ]),
    makeArtwork('movie|film|2001', {
      id: 1,
      tmdbId: 1,
      poster: '/film.jpg',
      backdrop: '/film-back.jpg',
      fetchedAt: 1,
    }),
    makeArtwork('show|show|', {
      id: 2,
      tmdbId: 2,
      poster: '/show.jpg',
      seasons: JSON.stringify({ 1: '/season-1.jpg' }),
      fetchedAt: 1,
    }),
  ];
}

describe('/api/all', () => {
  let app: TestApp;

  beforeAll(async () => {
    app = await TestApp.start();
  });

  // each test changes a library of its own
  beforeEach(async () => {
    await app.db.getRepository(WatchStateEntity).clear();
    await app.db.manager.save(makeLibrary());
    await writeMedia('Film.2001.1080p/Film.2001.mkv', '0123456789');
  });

  afterEach(() => jest.restoreAllMocks());
  afterAll(() => app.close());

  const writeMedia = async (path: string, content: string | Buffer) => {
    await mkdir(dirname(join(mediaFolder, path)), { recursive: true });
    await writeFile(join(mediaFolder, path), content);
  };

  /** what a menu path answers */
  const get = async (path: string) => (await app.kodi(path).expect(200)).body;

  /** [label, path] of each item of a list */
  const list = async (path: string) =>
    (await get(path)).items.map((item) => [item.label, item.path]);

  const labels = async (path: string) =>
    (await list(path)).map(([label]) => label);

  /** the paths of the context menu's items, by their names */
  const menuOf = (item: any): Record<string, string> =>
    Object.fromEntries(
      item.contextMenus.map(({ name, urlParams }) => [name, urlParams.path]),
    );

  const watchedIds = async () =>
    (await app.db.getRepository(WatchStateEntity).findBy({ watched: true }))
      .map((state) => state.fileId)
      .sort((a, b) => a - b);

  describe('lists', () => {
    it('the menu', async () => {
      expect(await list('all')).toEqual([
        ['Movies', 'all/movie'],
        ['Shows', 'all/show'],
        ['Scan for new Files', 'all/scan'],
        ['Re-Scan Files', 'all/scan-all'],
      ]);
    });

    it('movies, without those that only have a sample', async () => {
      const { category, items } = await get('all/movie');
      expect(category).toBe('All movies');
      expect(items.map((item) => item.label).sort()).toEqual(['Film', 'Other']);
      expect(items.find((item) => item.label === 'Film')).toEqual({
        isFolder: true,
        label: 'Film',
        path: 'all/2',
        plot: '1 file',
        thumb: IMAGES + 'w500/film.jpg',
        fanart: IMAGES + 'w1280/film-back.jpg',
        watchedCount: 0,
        totalCount: 1,
        contextMenus: [
          {
            name: 'Mark all watched',
            urlParams: { action: 'query', path: 'all/watched-title/2' },
          },
        ],
      });
    });

    it('shows: versions count once, specials not at all', async () => {
      const { category, items } = await get('all/show');
      expect(category).toBe('All shows');
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({
        label: 'Show',
        path: 'all/1',
        plot: '7 files',
        watchedCount: 0,
        totalCount: 4,
      });
    });

    it("a show's seasons, specials last", async () => {
      const { category, items, nosort } = await get('all/1');
      expect([category, nosort]).toEqual(['Show', true]);
      expect(items.map((item) => [item.label, item.path, item.plot])).toEqual([
        ['1 Sezonas', 'all/1/1', '4 files'],
        ['2 Sezonas', 'all/1/2', '2 files'], // without the sample
        ['Specials', 'all/1/0', '1 file'],
      ]);
      expect(items.map((item) => item.thumb)).toEqual([
        IMAGES + 'w500/season-1.jpg',
        IMAGES + 'w500/show.jpg',
        IMAGES + 'w500/show.jpg',
      ]);
    });

    it("a season's episodes in order", async () => {
      expect(await list('all/1/2')).toEqual([
        ['Show.S02E01.mkv', '/api?path=all/play/22'],
        ['Show.S02E10.mkv', '/api?path=all/play/21'],
      ]);
      expect(await labels('all/1/0')).toEqual(['Show.S00E01.mkv']);
    });

    it('a season in two versions: the versions, then their episodes', async () => {
      const { items } = await get('all/1/1');
      expect(items.map((item) => [item.label, item.path])).toEqual([
        ['1080p · BluRay · x264 — GRP', 'all/1/1/11'],
        ['2160p · WEB-DL · x265 — GRP', 'all/1/1/13'],
      ]);
      expect(items[0].plot).toBe('2 episodes · 1.95 KB\n' + FHD);
      expect(menuOf(items[0])).toEqual({
        'Mark all watched': 'all/watched-title/1/1/11',
        'Hide this version': 'all/hide-version/1/1/11',
      });

      expect(await labels('all/1/1/13')).toEqual([
        'Show.S01E01.2160p.mkv',
        'Show.S01E02.2160p.mkv',
      ]);
      // any file of it opens it; one that's gone, the season
      expect(await labels('all/1/1/14')).toEqual(await labels('all/1/1/13'));
      expect(await labels('all/1/1/99')).toEqual(await labels('all/1/1'));
    });

    it("a movie's file, all of it", async () => {
      await app.db.manager.save(
        makeState(41, {
          position: 600,
          duration: 2700,
          playCount: 1,
          lastPlayed: Date.UTC(2026, 2, 4, 5, 6, 7),
        }),
      );
      const { category, items } = await get('all/2');
      expect(category).toBe('Film');
      expect(items).toEqual([
        {
          isFolder: false,
          isPlayable: true,
          IsPlayable: true,
          mediatype: 'video',
          label: 'Film.2001.mkv',
          path: '/api?path=all/play/41',
          plot: 'Size 1000.00 B',
          size: 1000,
          duration: 2700,
          thumb: IMAGES + 'w500/film.jpg',
          fanart: IMAGES + 'w1280/film-back.jpg',
          playcount: 1,
          resume: { position: 600, total: 2700 },
          lastplayed: '2026-03-04 05:06:07',
          contextMenus: [
            ['Mark watched', 'all/watched/41'],
            ['Mark unwatched', 'all/unwatched/41'],
            ['Hide from library', 'all/hide-file/41'],
            ['Delete file', 'all/delete/41'],
          ].map(([name, path]) => ({
            name,
            urlParams: { action: 'query', path },
          })),
        },
      ]);
    });

    it("a torrent's file can't be deleted from here", async () => {
      const menu = menuOf((await get('all/3')).items[0]);
      expect(menu).not.toHaveProperty('Delete file');
      expect(menu['Show torrent']).toBe('torr/torrent-context/7');
    });

    it('marks from the chapters', async () => {
      const [first, second] = (await get('all/1/2')).items;
      expect(first).toMatchObject({
        skip: [{ kind: 'intro', start: 0, end: 60 }],
        creditsAt: 2430,
      });
      expect(second).not.toHaveProperty('skip');
      expect(second).not.toHaveProperty('creditsAt');
    });

    it.each(['all/99', 'all/nope'])('%s: not found', async (path) => {
      expect(await get(path)).toMatchObject({
        notification: expect.stringMatching(/^Not found/),
        updateList: false,
      });
    });

    it('every folder listed opens', async () => {
      const opened = new Set<string>();
      const open = async (path: string) => {
        if (opened.has(path)) {
          return;
        }
        opened.add(path);
        const { items } = await get(path);
        expect([path, items?.length > 0]).toEqual([path, true]);
        for (const item of items.filter((i) => i.isFolder)) {
          await open(item.path);
        }
      };
      await Promise.all(['all/movie', 'all/show', 'all/recent'].map(open));
      expect(opened.size).toBe(3 + 3 + 3 + 2);
    });

    it('Recently added', async () => {
      const { category, items } = await get('all/recent');
      expect(category).toBe('Recently added');
      // the one found last (highest id) first
      expect(items.map((item) => item.label)).toEqual([
        'Other',
        'Film',
        'Show',
      ]);
      expect(items[0].plot).toBe('New movie'); // no date
      expect(items[1]).toMatchObject({
        label: 'Film',
        path: 'all/2',
        plot: 'New movie\nAdded 3 days ago',
        date: expect.stringMatching(/^\d\d\.\d\d\.\d{4}$/),
      });
    });

    it('Continue watching: with the folder it is in, until hidden', async () => {
      const report = { position: 600, duration: 2700 };
      await app.http().post('/api/state/13').send(report).expect(200);

      const { category, items } = await get('all/continue');
      expect(category).toBe('Continue watching');
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({
        label: 'Show.S01E01.2160p.mkv',
        path: '/api?path=all/play/13',
        resume: { position: 600, total: 2700 },
        folder: 'all/1/1/13',
        folderTitle: 'Show',
      });

      const hide = menuOf(items[0])['Hide from Continue watching'];
      expect(hide).toBe('all/hide/13');
      expect((await get(hide)).notification).toMatch(/^Hidden/);
      expect((await get('all/continue')).items).toEqual([]);
    });
  });

  describe('marking', () => {
    it('a file', async () => {
      expect(await get('all/watched/41')).toEqual({
        notification: 'Marked as watched',
        refreshContainer: true,
        updateList: false,
      });
      expect(await watchedIds()).toEqual([41]);

      const { notification } = await get('all/unwatched/41');
      expect(notification).toBe('Marked as unwatched');
      expect(await watchedIds()).toEqual([]);
    });

    it.each([
      ['a movie', '2', [41]],
      ['a season', '1/2', [21, 22, 23]],
      ['the specials', '1/0', [31]],
      ['a version', '1/1/13', [13, 14]],
      ['a show', '1', [11, 12, 13, 14, 21, 22, 23, 31]],
    ])('%s', async (_, path, ids) => {
      await get('all/watched-title/' + path);
      expect(await watchedIds()).toEqual(ids);
      await get('all/unwatched-title/' + path);
      expect(await watchedIds()).toEqual([]);
    });

    it.each([
      'all/watched/99',
      'all/unwatched/nope',
      'all/watched-title/99',
      'all/unwatched-title/1/1/99',
      'all/hide/99',
      'all/hide-file/99',
      'all/hide-version/1/1/99',
    ])('%s: not found', async (path) => {
      expect((await get(path)).notification).toMatch(/^404: .* not found$/);
    });
  });

  describe('hiding and deleting', () => {
    it('hides a file', async () => {
      const { notification } = await get('all/hide-file/21');
      expect(notification).toMatch(/^Hidden from the library/);
      expect(await labels('all/1/2')).toEqual(['Show.S02E01.mkv']);
    });

    it('hides a version: the other one is the season', async () => {
      const { notification } = await get('all/hide-version/1/1/11');
      expect(notification).toMatch(/^Hidden 2 files/);
      expect(await labels('all/1/1')).toEqual([
        'Show.S01E01.2160p.mkv',
        'Show.S01E02.2160p.mkv',
      ]);
    });

    it('deletes a file, from the disk too', async () => {
      const path = join(mediaFolder, 'Film.2001.1080p/Film.2001.mkv');
      await access(path);
      expect(await get('all/delete/41')).toEqual({
        notification: 'successfully deleted',
        refreshContainer: true,
        updateList: false,
      });
      await expect(access(path)).rejects.toThrow('ENOENT');
      expect(await labels('all/movie')).toEqual(['Other']);
    });

    it("can't delete what isn't there", async () => {
      expect((await get('all/delete/99')).notification).toBe('delete failed');
    });
  });

  it.each([
    ['all/scan', false],
    ['all/scan-all', true],
  ])('%s starts a scan', async (path, all) => {
    const scan = jest
      .spyOn(app.get(VideoFilesFacade), 'updateFsVideoFiles')
      .mockReturnValue();
    expect((await get(path)).notification).toMatch(/^Scanning for/);
    expect(scan).toHaveBeenCalledTimes(1);
    expect(scan.mock.calls[0][0] ?? false).toBe(all);
  });

  // ranges, disconnects: streamer.service.spec.ts
  describe('playing', () => {
    // as listed, and without the rewrite
    it.each(['/api?path=all/play/41', '/api/all/play/41'])(
      '%s',
      async (url) => {
        const { headers, body } = await app.http().get(url).expect(200);
        expect(headers).toMatchObject({
          'content-type': 'video/x-matroska',
          'content-length': '10',
          'accept-ranges': 'bytes',
        });
        expect(body.toString()).toBe('0123456789');

        const part = await app
          .http()
          .get(url)
          .set('Range', 'bytes=4-')
          .expect(206);
        expect(part.headers['content-range']).toBe('bytes 4-9/10');
        expect(part.body.toString()).toBe('456789');

        const head = await app.http().head(url).expect(200);
        expect(head.headers['content-length']).toBe('10');
      },
    );

    it.each(['99', 'nope'])('an unknown file: %s', async (id) => {
      const { notification } = await get('all/play/' + id);
      expect(notification).toMatch(`404: id #${id} not `);
    });

    it('a file that is gone starts a scan', async () => {
      const scan = jest
        .spyOn(app.get(VideoFilesFacade), 'updateFsVideoFiles')
        .mockReturnValue();
      const { notification } = await get('all/play/22');
      expect(notification).toBe('404: file not found');
      expect(scan).toHaveBeenCalled();
    });
  });

  // plain JSON, not a menu
  describe('next', () => {
    it('the episode after it', async () => {
      const { body } = await app.http().get('/api/all/next/22').expect(200);
      expect(body).toEqual({
        current: {
          fileId: 22,
          titleId: 1,
          title: 'Show',
          season: 2,
          episode: 1,
          fileName: 'Show.S02E01.mkv',
          path: '/api?path=all/play/22',
          duration: 2700,
          skip: [{ kind: 'intro', start: 0, end: 60 }],
          creditsAt: 2430,
          thumb: IMAGES + 'w500/show.jpg',
        },
        next: expect.objectContaining({ fileId: 21, episode: 10 }),
        popupAt: 0.9, // where the credits start
      });
    });

    it('nothing after a movie', async () => {
      const { body } = await app.http().get('/api/all/next/41').expect(200);
      expect(body).toMatchObject({ current: { fileId: 41 }, next: null });
    });

    it('an unknown file', async () => {
      const { body } = await app.http().get('/api/all/next/99').expect(200);
      expect(body.notification).toBe('404: id #99 not found');
    });
  });

  describe('subtitles', () => {
    const FOLDER = 'Film.2001.1080p/.Subs/'; // (a hidden folder is fine)
    const TEXT = '1\n00:00:01,000 --> 00:00:02,000\nŠiandien ąžuolas\n';

    beforeEach(async () => {
      await writeMedia(FOLDER + 'Film.2001.lt.srt', '\ufeff' + TEXT);
      await writeMedia(FOLDER + 'Film.2001.en.idx', '# VobSub index file');
      await writeMedia(FOLDER + 'Film.2001.en.sub', Buffer.from('0123456789'));
      await app.db.manager.save(
        [
          { id: 1, name: 'Film.2001.lt.srt', format: 'srt', cues: 600 },
          { id: 2, name: 'Film.2001.en.idx', format: 'vobsub', cues: null },
        ].map(({ id, name, format, cues }) =>
          Object.assign(new SubtitleEntity(), {
            id,
            path: join(mediaFolder, FOLDER, name),
            relativePath: FOLDER + name,
            fileId: 41,
            match: 'name',
            format,
            size: 1,
            hash: 'hash' + id,
            cues,
            soundCues: cues && 0,
            deleted: false,
            addedAt: 1,
          }),
        ),
      );
    });

    it('of a file, their urls answered', async () => {
      const { body } = await app.http().get('/api/all/subtitles/41');
      expect(body.fileId).toBe(41);
      const [english, lithuanian] = body.subtitles; // by language
      expect(english).toMatchObject({
        id: 2,
        url: expect.stringMatching(/^\/api\/all\/subtitle\/2\/.*en\.idx$/),
        subUrl: expect.stringMatching(/^\/api\/all\/subtitle\/2\/.*en\.sub$/),
        format: 'vobsub',
        language: 'en',
      });
      expect(lithuanian).toMatchObject({
        id: 1,
        url: expect.stringMatching(/^\/api\/all\/subtitle\/1\/.*lt\.srt$/),
        format: 'srt',
        language: 'lt',
        otherRelease: null,
      });

      for (const url of [english.url, english.subUrl, lithuanian.url]) {
        await app.http().head(url).expect(200);
      }
    });

    it('a text one, without its BOM', async () => {
      const { headers, body, text } = await app
        .http()
        .get('/api/all/subtitle/1/SDH.lt.srt')
        .buffer()
        .expect(200);
      expect(headers['content-type']).toBe(
        'application/x-subrip; charset=utf-8',
      );
      expect(headers['cache-control']).toBe('no-cache');
      expect(text ?? body.toString()).toBe(TEXT);
    });

    it("a VobSub's two files, in pieces", async () => {
      const index = await app.http().get('/api/all/subtitle/2/en.idx');
      expect(index.headers['content-type']).toBe('text/plain; charset=utf-8');
      expect(index.text).toBe('# VobSub index file');

      const url = '/api/all/subtitle/2/en.sub';
      const whole = await app.http().get(url).expect(200);
      expect(whole.headers).toMatchObject({
        'content-type': 'application/octet-stream',
        'accept-ranges': 'bytes',
        'cache-control': 'no-cache',
      });
      expect(whole.body.toString()).toBe('0123456789');
      const part = await app.http().get(url).set('Range', 'bytes=2-4');
      expect([part.status, part.body.toString()]).toEqual([206, '234']);
    });

    it.each([
      ['/api/all/subtitles/99', '404: id #99 not found'],
      ['/api/all/subtitle/99/en.srt', '404: subtitle #99 not found'],
    ])('%s', async (url, notification) => {
      const { body } = await app.http().get(url).expect(200);
      expect(body.notification).toBe(notification);
    });
  });

  it("the db isn't changed by listing", async () => {
    const files = () =>
      app.db.getRepository(FileEntity).find({ order: { id: 'ASC' } });
    const before = await files();
    for (const path of ['all/movie', 'all/show', 'all/1/1', 'all/recent']) {
      await get(path);
    }
    expect(await files()).toEqual(before);
  });
});
