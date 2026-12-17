import { TestApp } from '../../../test/app';
import { addFiles, makeFile, makeTitle } from '../../../test/entities';
import { TorrentEntity } from '../../Shared/Entity/torrent.entity';
import { TitleTypeEnum } from '../../Shared/Enum/title-type.enum';
import { LinkomanijaClient } from '../../Torrent/SearchClient/LinkomanijaClient/linkomanija.client';
import { TorrentService } from './torrent.service';

const makeTorrent = (id: number, fields: Partial<TorrentEntity>) =>
  Object.assign(new TorrentEntity(), {
    id,
    magnet: 'magnet:?xt=urn:btih:' + id,
    name: 'Torrent ' + id,
    path: '/media',
    stopped: true, // else it's started with the server
    progress: 1,
    size: 2048,
    ...fields,
  });

describe('/api/torr', () => {
  let app: TestApp;

  beforeAll(async () => {
    const film = makeTitle(1, 'Film', TitleTypeEnum.movie);
    app = await TestApp.start([
      film,
      makeTorrent(7, {}),
      makeTorrent(8, { progress: 0.5, transmissionId: 3 }),
      makeTorrent(9, { name: 'Without files' }),
      ...addFiles(film, [
        makeFile(1, 'Film.2001/Film.2001.mkv', { torrentId: 7 }),
        makeFile(2, 'Film.2001.2160p/Film.2001.mkv', { torrentId: 8 }),
      ]),
    ]);
  });

  afterEach(() => jest.restoreAllMocks());
  afterAll(() => app.close());

  describe.each([
    ['/api/', (path: string) => app.http().get('/api/' + path)],
    ['/api?path=', (path: string) => app.kodi(path)],
  ])('%s', (_, get) => {
    // none of it reaches a tracker, webtorrent or Transmission
    it.each<[string, keyof TorrentService, string[]]>([
      ['torr', 'getMenu', []],
      ['torr/torrs', 'getTorrents', []],
      ['torr/torr/7', 'getTorrentFiles', ['7']],
      ['torr/torrent/7', 'getOneTorrentAsList', ['7']],
      ['torr/torrent-context/7', 'getOneTorrentAsListFromContextMenu', ['7']],
      ['torr/recent/LM', 'getRecentSearches', ['LM']],
      ['torr/add/7', 'add', ['7']],
      ['torr/custom-menu/LM', 'getCustomMenu', ['LM', '']],
      ['torr/custom-menu/LM/', 'getCustomMenu', ['LM', '']],
      ['torr/custom-menu/LM/top', 'getCustomMenu', ['LM', 'top']],
      ['torr/custom-menu/LM/top/53/7', 'getCustomMenu', ['LM', 'top/53/7']],
      ['torr/delete/7', 'deleteTorrent', ['7']],
      ['torr/resume/7', 'resumeTorrent', ['7']],
      ['torr/stop/7', 'stopTorrent', ['7']],
      ['torr/stop-transmission/7', 'stopTransmissionTorrent', ['7']],
      ['torr/add-transmission/7', 'addTransmissionTorrent', ['7']],
    ])('%s', async (path, method, args) => {
      const spy = jest
        .spyOn(app.get(TorrentService), method as any)
        .mockResolvedValue({ answer: path });
      const { body } = await get(path).expect(200);
      expect(body).toEqual({ answer: path });
      expect(spy.mock.calls).toEqual([args]);
    });
  });

  it('search', async () => {
    const search = jest
      .spyOn(app.get(TorrentService), 'search')
      .mockResolvedValue({ answer: 1 } as any);
    await app.http().get('/api/torr/search/LM?search=a%20b%26c').expect(200);
    await app.kodi('torr/search/LM', { search: 'ą č' }).expect(200);
    expect(search.mock.calls).toEqual([
      ['a b&c', 'LM'],
      ['ą č', 'LM'],
    ]);
  });

  it('the tracker menus lead to its lists', async () => {
    const getTop = jest
      .spyOn(app.get(LinkomanijaClient), 'getTop')
      .mockResolvedValue([]);
    let path = 'torr';
    for (const label of ['LM Top', 'TV LT', 'Savaitės']) {
      const { body } = await app.kodi(path).expect(200);
      path = body.items.find((item) => item.label === label).path;
    }
    const { body } = await app.kodi(path).expect(200);
    expect(body.category).toBe('LM Top, TV LT, Savaitės');
    expect(getTop).toHaveBeenCalledWith('28', '7');
  });

  it('the torrents, those with files, and what can be done with them', async () => {
    const { body } = await app.kodi('torr/torrs').expect(200);
    expect(
      body.items.map(({ label, path, plot, contextMenus }) => ({
        label,
        path,
        plot,
        menus: contextMenus.map((menu) => menu.urlParams.path),
      })),
    ).toEqual([
      {
        label: 'Torrent 7',
        path: '/torr/torr/7',
        plot: 'Size 2.00 KB\nwt\n100% Stopped',
        menus: ['/torr/add-transmission/7', '/torr/delete/7'],
      },
      {
        label: 'Torrent 8',
        path: '/torr/torr/8',
        plot: 'Size 2.00 KB\ntransm + wt\n50% Stopped',
        menus: [
          '/torr/resume/8',
          '/torr/stop-transmission/8',
          '/torr/delete/8',
        ],
      },
    ]);

    const { body: files } = await app.kodi(body.items[0].path).expect(200);
    expect(files).toMatchObject({
      category: 'Torrent 7',
      items: [{ label: 'Film.2001.mkv', path: '/api?path=all/play/1' }],
    });
  });
});
