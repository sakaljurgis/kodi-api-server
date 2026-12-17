import { TestApp } from '../../test/app';
import { addFiles, makeFile, makeState, makeTitle } from '../../test/entities';

// the rules are in watch-state.service.spec.ts
describe('/api/state', () => {
  let app: TestApp;

  beforeAll(async () => {
    const show = makeTitle(1, 'Show');
    app = await TestApp.start([
      show,
      ...addFiles(show, [
        makeFile(1, 'Show.S01/Show.S01E01.mkv'),
        makeFile(2, 'Show.S01/Show.S01E02.mkv'),
        makeFile(3, 'Show.S01/Show.S01E03.mkv'),
      ]),
      makeState(1, {
        position: 600,
        duration: 2700,
        lastPlayed: 1000,
        updatedAt: 1000,
      }),
    ]);
  });

  afterAll(() => app.close());

  it('GET: the resume point', async () => {
    const { body } = await app.http().get('/api/state/1').expect(200);
    expect(body).toEqual({
      fileId: 1,
      position: 600,
      duration: 2700,
      watched: false,
      playcount: 0,
      lastPlayed: 1000,
    });
  });

  it('POST: what a player reports (200, not 201)', async () => {
    const report = { position: 900.5, duration: 2700, client: 'test' };
    const { body } = await app
      .http()
      .post('/api/state/2')
      .send(report)
      .expect(200);
    expect(body).toMatchObject({ fileId: 2, position: 900.5, watched: false });

    const { body: stored } = await app.http().get('/api/state/2');
    expect(stored).toEqual(body);
  });

  it('POST: the end', async () => {
    const { body } = await app
      .http()
      .post('/api/state/3')
      .send({ position: 2700, duration: 2700, event: 'end' });
    expect(body).toMatchObject({ position: 0, watched: true, playcount: 1 });
  });

  it.each([
    ['no body', undefined],
    ['no position', { duration: 2700 }],
  ])('POST: %s', async (_, report) => {
    const { body } = await app.http().post('/api/state/1').send(report);
    expect(body.notification).toBe('400: position (seconds) is required');
  });

  it('an unknown file', async () => {
    const { body } = await app.http().get('/api/state/99').expect(200);
    expect(body.notification).toMatch(/^404: /);
  });
});
