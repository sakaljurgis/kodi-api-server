import { mkdir, utimes, writeFile } from 'fs/promises';
import { join } from 'path';
import { staticFolder, TestApp } from '../../test/app';

describe('static files', () => {
  let app: TestApp;

  beforeAll(async () => {
    app = await TestApp.start();
    const files = {
      'notes.txt': '0123456789',
      'empty.bin': '',
      'Aplankas ž/failas č.txt': 'labas',
      'Aplankas ž/.hidden': 'secret',
      'Aplankas ž/giliau/a.txt': 'a',
    };
    for (const [path, content] of Object.entries(files)) {
      await mkdir(join(staticFolder, path, '..'), { recursive: true });
      await writeFile(join(staticFolder, path), content);
    }
    const modified = new Date('2026-03-04T05:06:07Z');
    await utimes(join(staticFolder, 'notes.txt'), modified, modified);
  });

  afterAll(() => app.close());

  const FOLDER = '/' + encodeURIComponent('Aplankas ž');

  it.each([
    ['/notes.txt', '0123456789'],
    ['/notes.txt?download=1', '0123456789'],
    [FOLDER + '/' + encodeURIComponent('failas č.txt'), 'labas'],
    [FOLDER + '/giliau/a.txt', 'a'],
  ])('a file: %s', async (url, content) => {
    const { headers, text } = await app.http().get(url).expect(200);
    expect(headers['content-type']).toMatch(/^text\/plain/);
    expect(text).toBe(content);
  });

  it('a range of a file', async () => {
    const { headers, text } = await app
      .http()
      .get('/notes.txt')
      .set('Range', 'bytes=2-4')
      .expect(206);
    expect(text).toBe('234');
    expect(headers['content-range']).toBe('bytes 2-4/10');
  });

  it('HEAD of a file', async () => {
    const { headers } = await app.http().head('/notes.txt').expect(200);
    expect(headers['content-length']).toBe('10');
  });

  /** [link, the rest of its line] of each line of a folder's index */
  const getIndex = async (url: string) => {
    const { headers, text } = await app.http().get(url).expect(200);
    expect(headers['content-type']).toMatch(/^text\/html/);
    return [...text.matchAll(/<a href="([^"]*)">[^<]*<\/a>([^<\n]*)/g)].map(
      ([, link, rest]) => [link, rest.trim().replace(/\s+/g, ' ')],
    );
  };

  it.each(['/', '/?C=M'])('the index of %s', async (url) => {
    const index = new Map((await getIndex(url)) as [string, string][]);
    expect([...index.keys()].sort()).toEqual(
      ['../', 'Aplankas ž/', 'empty.bin', 'notes.txt'].sort(),
    );
    expect(index.get('notes.txt')).toBe('04-Mar-2026 05:06:07 10');
    expect(index.get('empty.bin')).toMatch(/ 0$/);
    expect(index.get('Aplankas ž/')).toMatch(/ -$/);
  });

  it.each([FOLDER, FOLDER + '/'])('the index of %s', async (url) => {
    const links = (await getIndex(url)).map(([link]) => link);
    // without the hidden file
    expect(links.sort()).toEqual(['../', 'failas č.txt', 'giliau/']);
  });

  it.each([
    ['/nope.txt', '404: Path is is not found: /nope.txt'],
    ['/nope/deeper?a=1', '404: Path is is not found: /nope/deeper'],
    // out of the static folder
    ['/%2e%2e/db/test.sqlite', '401: You are not authorized'],
    ['/..%2fdb/test.sqlite', '401: You are not authorized'],
  ])('%s is refused', async (url, message) => {
    const { body } = await app.http().get(url).expect(200);
    expect(body.notification).toContain(message);
  });

  it("a hidden file isn't there", async () => {
    const log = jest.spyOn(process.stderr, 'write').mockReturnValue(true);
    const { text } = await app
      .http()
      .get(FOLDER + '/.hidden')
      .expect(404);
    expect(text).not.toContain('secret');
    log.mockRestore();
  });
});
