import { TestApp } from '../../../test/app';
import { RecentSearchesService } from '../RecentSearches/recent-searches.service';
import { LrtApiClient } from './LrtApiClient/lrt-api.client';

const RESULTS = {
  page: 1,
  total: 1,
  items: [
    {
      label: 'Laida',
      date: '2026-03-04',
      thumb: 'https://example.com/a.jpg',
      url: '/mediateka/irasas/123/laida-ž',
      categoryId: '45',
    },
  ],
};

// LRT's answers are made up: nothing is asked from it
describe('/api/lrt', () => {
  let app: TestApp;
  let client: LrtApiClient;

  beforeAll(async () => {
    app = await TestApp.start();
    client = app.get(LrtApiClient);
  });

  afterEach(() => jest.restoreAllMocks());
  afterAll(() => app.close());

  const get = async (path: string, params?: Record<string, string>) =>
    (await app.kodi(path, params).expect(200)).body;

  it('the menu', async () => {
    const { items } = await get('lrt');
    expect(items.map((item) => item.path)).toEqual([
      'lrt/search',
      'lrt/recent',
      'lrt/tema/viskas',
    ]);
  });

  it('search, remembered', async () => {
    const search = jest
      .spyOn(client, 'searchCategories')
      .mockResolvedValue(RESULTS as any);
    const remember = jest
      .spyOn(app.get(RecentSearchesService), 'addRecentSearch')
      .mockResolvedValue();
    const { category, items } = await get('lrt/search', {
      search: 'žinių & ko',
    });
    expect(search).toHaveBeenCalledWith('žinių & ko');
    expect(remember).toHaveBeenCalledWith('lrt', 'žinių & ko');
    expect(category).toBe('LRT žinių & ko');
    expect(items[0]).toMatchObject({ label: 'Laida', path: 'lrt/cat/45' });
  });

  it('recent searches', async () => {
    const recent = jest
      .spyOn(app.get(RecentSearchesService), 'getRecentSearches')
      .mockResolvedValue({ items: [] } as any);
    expect(await get('lrt/recent')).toEqual({ items: [] });
    expect(recent).toHaveBeenCalledWith('lrt', 'lrt/search');
  });

  it('a topic', async () => {
    const search = jest
      .spyOn(client, 'searchCategories')
      .mockResolvedValue(RESULTS as any);
    await get('lrt/tema/viskas');
    expect(search).toHaveBeenCalledWith('viskas');
  });

  it("a category's episodes, each one's path plays it", async () => {
    const getCategory = jest
      .spyOn(client, 'getCategory')
      .mockResolvedValue(RESULTS as any);
    const getPlaylist = jest
      .spyOn(client, 'getPlaylist')
      .mockResolvedValue('https://example.com/playlist.m3u8');

    const { items } = await get('lrt/cat/45');
    expect(getCategory).toHaveBeenCalledWith('45');
    expect(items[0]).toMatchObject({
      label: 'Laida 2026-03-04',
      path: 'lrt/play/mediateka/irasas/123/laida-ž',
      action: 'query',
    });

    expect(await get(items[0].path)).toMatchObject({
      play: 'https://example.com/playlist.m3u8',
      updateList: false,
    });
    // all of the path, decoded
    expect(getPlaylist).toHaveBeenCalledWith('mediateka/irasas/123/laida-ž');
  });

  it('plays without the rewrite too', async () => {
    const getPlaylist = jest
      .spyOn(client, 'getPlaylist')
      .mockResolvedValue('https://example.com/playlist.m3u8');
    await app
      .http()
      .get('/api/lrt/play/mediateka/irasas/123/laida%20%C5%BE?a=1')
      .expect(200);
    expect(getPlaylist).toHaveBeenCalledWith('mediateka/irasas/123/laida ž');
  });
});
