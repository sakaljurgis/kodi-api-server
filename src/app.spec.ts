import { readdir } from 'fs/promises';
import { join } from 'path';
import { TestApp } from '../test/app';
import { addFiles, makeFile, makeTitle } from '../test/entities';
import { BackupService } from './Backup/backup.service';
import { TorrentService } from './KodiApi/Torrent/torrent.service';
import { TitleTypeEnum } from './Shared/Enum/title-type.enum';

describe('the server', () => {
  const backupFolder = join(process.env.DATA_ROOT, 'backups');
  let app: TestApp;

  beforeAll(async () => {
    process.env.BACKUP_FOLDER = backupFolder;
    const show = makeTitle(1, 'Show');
    const film = makeTitle(2, 'Film', TitleTypeEnum.movie);
    app = await TestApp.start([
      show,
      film,
      ...addFiles(show, [makeFile(1, 'Show.S01/Show.S01E01.mkv')]),
      ...addFiles(film, [makeFile(2, 'Film.2001/Film.2001.mkv')]),
    ]);
  });

  afterAll(() => app.close());

  const labels = (body: any) => body.items.map((item) => item.label);

  it('makes a backup when it starts', async () => {
    await app.get(BackupService).backUp(); // (the one that's running)

    const [name] = await readdir(backupFolder);
    expect(name).toMatch(/^\d{4}-\d\d-\d\d$/);
    expect(await readdir(join(backupFolder, name))).toContain('test.sqlite');
  });

  describe('menus', () => {
    it('/api', async () => {
      const { body } = await app.http().get('/api').expect(200);
      expect(body).toMatchObject({
        category: 'Menu',
        content: 'videos',
        updateList: true,
        nosort: true,
      });
      expect(body.items).toEqual(
        [
          ['Continue watching', 'all/continue'],
          ['Recently added', 'all/recent'],
          ['Movies', 'all/movie'],
          ['Shows', 'all/show'],
          ['Scan for new Files', 'all/scan'],
          ['Re-Scan Files', 'all/scan-all'],
        ].map(([label, path]) => ({ isFolder: true, label, path })),
      );
    });

    it('/api/test: a select list with a search', async () => {
      const { body } = await app.http().get('/api/test');
      expect(body).toMatchObject({ selectList: true, updateList: false });
      expect(body.items[3]).toEqual({
        isFolder: false,
        action: 'search',
        label: 'select 4 search',
        path: 'test',
      });
    });
  });

  // Kodi asks for everything like this, and plays /api?path=all/play/<id>
  describe('/api?path=…', () => {
    it.each([
      ['', ['Continue watching', 'Recently added']],
      ['all/show', ['Show']],
      ['all/movie', ['Film']],
      ['all/1/1', ['Show.S01E01.mkv']],
      // some menus' paths start with one
      ['/all/movie', ['Film']],
    ])('"%s"', async (path, expected) => {
      const { body } = await app.kodi(path);
      expect(labels(body).slice(0, 2)).toEqual(expected);
    });

    it('not encoded', async () => {
      const { body } = await app.http().get('/api?path=all/movie');
      expect(labels(body)).toEqual(['Film']);
    });

    it('wins over the path it is added to', async () => {
      const { body } = await app.http().get('/api/all/movie?path=all/show');
      expect(labels(body)).toEqual(['Show']);
    });

    it('keeps the other parameters', async () => {
      const search = jest
        .spyOn(app.get(TorrentService), 'search')
        .mockResolvedValue({ items: [] } as any);
      const text = 'Šerlokas & co, 50%+ #1?';
      await app.kodi('torr/search/LM', { search: text }).expect(200);
      expect(search).toHaveBeenCalledWith(text, 'LM');
    });
  });

  // Kodi only shows what's wrong with a 200
  describe('errors are notifications', () => {
    it.each([
      ['a path that is not there', '/api/nope', 'Path is is not found'],
      ['an unknown id', '/api/all/play/99', 'id #99 not found'],
    ])('%s', async (_, url, message) => {
      const { body } = await app.http().get(url).expect(200);
      expect(body).toMatchObject({
        notification: expect.stringContaining('404: ' + message),
        refreshContainer: false,
        updateList: false,
        response: { statusCode: 404 },
      });
    });

    it('a POST that is not there', async () => {
      const { body } = await app.http().post('/api/nope').expect(200);
      expect(body.notification).toBe('404: Cannot POST /api/nope');
    });

    it('a body that is not JSON', async () => {
      const { body } = await app
        .http()
        .post('/api/state/1')
        .set('Content-Type', 'application/json')
        .send('{position')
        .expect(200);
      expect(body.notification).toMatch(/^400: /);
    });

    it('a URL that cannot be decoded', async () => {
      const { body } = await app.http().get('/%').expect(200);
      expect(body.notification).toMatch(/^400: /);
    });
  });

  it('no ETag: lists are never answered with a 304', async () => {
    const { headers } = await app.http().get('/api').expect(200);
    expect(headers).not.toHaveProperty('etag');
  });

  it.each(['/if', '/if/'])('%s: the control page', async (url) => {
    const { headers, text } = await app.http().get(url).expect(200);
    expect(headers['content-type']).toMatch(/^text\/html/);
    expect(text).toContain('</html>');
  });

  it('/try: the LRT categories', async () => {
    const { body } = await app.http().get('/try').expect(200);
    expect(body).toEqual([]);
  });

  describe('logs the requests', () => {
    /** the log's line about a request: without its time */
    const logged = async (text: string) => {
      for (let tries = 0; tries < 50; tries++) {
        const line = (await app.getRequestLog().catch(() => [])).find((l) =>
          l.includes(text),
        );
        if (line) {
          return line.slice(line.indexOf(' ') + 1);
        }
        await new Promise((resolve) => setTimeout(resolve, 20)); // written later
      }
    };

    it('decoded, with the query', async () => {
      await app.http().get('/api/nope/%C5%A1?a=1');
      expect(await logged('/š')).toMatch(/^\S+ GET \/api\/nope\/š\?a=1$/);
    });

    it("with the client's address behind a proxy", async () => {
      await app
        .http()
        .head('/api/nope/proxied')
        .set('X-Forwarded-For', '192.0.2.1');
      expect(await logged('/proxied')).toBe('192.0.2.1 HEAD /api/nope/proxied');
    });
  });
});
