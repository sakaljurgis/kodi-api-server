import { once } from 'events';
import { ReadStream } from 'fs';
import { mkdtemp, rm, writeFile } from 'fs/promises';
import { createServer, get, Server } from 'http';
import { AddressInfo } from 'net';
import { tmpdir } from 'os';
import { join } from 'path';
import { Request, Response } from 'express';
import * as request from 'supertest';
import { ReadStreamOptions } from '../Interface/read-stream-options.interface';
import { ReadStreamCreatableFile } from '../ReadStreamProvider/FileSystem/read-stream-creatable-file.dto';
import { RequestRangeService } from '../RequestRange/request-range.service';
import { ResponseHeadersService } from '../ResponseHeadersService/response-headers.service';
import { ResponseSenderService } from '../ResponseSender/response-sender.service';
import { StreamerService } from './streamer.service';

const MIME = 'video/x-matroska';

/** a file that remembers the streams opened on it */
class WatchedFile extends ReadStreamCreatableFile {
  readonly streams: ReadStream[] = [];

  createReadStream(options: ReadStreamOptions): ReadStream {
    const stream = super.createReadStream(options);
    this.streams.push(stream);
    return stream;
  }
}

describe('StreamerService, over HTTP', () => {
  const service = new StreamerService(
    new RequestRangeService(),
    new ResponseHeadersService(),
    new ResponseSenderService(),
  );
  let folder: string;
  let file: WatchedFile;
  let server: Server;

  beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), 'streamer-'));
    server = createServer((req, res) =>
      service.stream(req as Request, res as Response, file),
    ).listen(0, '127.0.0.1');
    await once(server, 'listening');
  });

  afterAll(async () => {
    server.close();
    // (not in @types/node 16) else an answer that never ends keeps jest running
    (server as any).closeAllConnections();
    await rm(folder, { recursive: true });
  });

  const makeFile = async (content: string | Buffer) => {
    const path = join(folder, 'video.mkv');
    await writeFile(path, content);
    return new WatchedFile(path, content.length, MIME);
  };
  /** the answer to a Range header (none: no header), its body as text */
  const getRange = async (range?: string) => {
    const response = await request(server)
      .get('/')
      .set(range === undefined ? {} : { Range: range })
      .buffer(true)
      .parse((res, done) => {
        let body = '';
        res.on('data', (chunk) => (body += chunk));
        res.on('end', () => done(null, body));
      });
    return {
      status: response.status,
      body: response.body,
      length: response.headers['content-length'],
      range: response.headers['content-range'],
      headers: response.headers,
    };
  };

  describe('a file of 10 bytes', () => {
    beforeEach(async () => {
      file = await makeFile('0123456789');
    });

    it('without a range: all of it, 200', async () => {
      const { headers, ...response } = await getRange();
      expect(response).toEqual({
        status: 200,
        body: '0123456789',
        length: '10',
        range: undefined,
      });
      expect(headers).toMatchObject({
        'content-type': MIME,
        'accept-ranges': 'bytes',
        'cache-control': 'no-cache',
      });
    });

    it.each([
      ['bytes=0-', '0123456789', 'bytes 0-9/10'],
      ['bytes=4-', '456789', 'bytes 4-9/10'],
      ['bytes=2-4', '234', 'bytes 2-4/10'],
      ['bytes=9-9', '9', 'bytes 9-9/10'],
      // the last 3
      ['bytes=-3', '789', 'bytes 7-9/10'],
    ])('%s', async (header, body, range) => {
      expect(await getRange(header)).toMatchObject({
        status: 206,
        body,
        length: String(body.length),
        range,
      });
    });

    it('a range after the end: 416 with the size', async () => {
      expect(await getRange('bytes=10-')).toMatchObject({
        status: 416,
        body: '',
        range: 'bytes */10',
      });
      expect(file.streams).toHaveLength(0);
    });

    // RFC 9110 14.1.2: up to the end of the file, not 416
    it.failing('a range that ends after the end', async () => {
      expect(await getRange('bytes=4-99')).toMatchObject({
        status: 206,
        body: '456789',
        range: 'bytes 4-9/10',
      });
    });

    it('HEAD: the headers only, the file is not opened', async () => {
      const response = await request(server).head('/').expect(200);
      expect(response.headers['content-length']).toBe('10');
      expect(file.streams).toHaveLength(0);
    });
  });

  it('closes the file when the player disconnects', async () => {
    file = await makeFile(Buffer.alloc(32 * 1024 * 1024));
    const { port } = server.address() as AddressInfo;
    const player = get({ port, host: '127.0.0.1' });
    const [response] = await once(player, 'response');
    await once(response, 'data');
    const [stream] = file.streams;
    expect(stream.destroyed).toBe(false);

    // (not once(): that fails on the stream's "premature close" error)
    const closed = new Promise((resolve) => stream.once('close', resolve));
    player.destroy();
    await closed;
    expect(stream.bytesRead).toBeLessThan(file.length);
  });

  it("cuts the connection when the file can't be read, and logs it", async () => {
    const log = jest.spyOn(console, 'error').mockImplementation();
    // a folder opens but can't be read
    file = new WatchedFile(folder, 10, MIME);
    await expect(getRange()).rejects.toThrow(/aborted|hang up/);
    expect(log).toHaveBeenCalledTimes(1);
    const [message, error] = log.mock.calls[0];
    expect(message).toBe(`streaming ${folder} failed:`);
    expect(String(error)).toContain('EISDIR');
    log.mockRestore();
  });

  it('only closes the file for a player that is already gone', () => {
    const readable = { destroy: jest.fn() };
    const response = { destroyed: true, writeHead: jest.fn() };
    new ResponseSenderService().send(
      response as unknown as Response,
      200,
      {},
      readable as unknown as ReadStream,
    );
    expect(readable.destroy).toHaveBeenCalled();
    expect(response.writeHead).not.toHaveBeenCalled();
  });
});

describe('RequestRangeService', () => {
  const service = new RequestRangeService();
  const rangeOf = (range: string, size: number) =>
    service.getRangeFromHeaders({ headers: { range } } as Request, size);

  it.each(['', 'bytes=-', 'seconds=1-2'])('"%s" is no range', (range) => {
    expect(rangeOf(range, 10)).toEqual({ start: 0, end: 9 });
  });

  // RFC 9110 14.1.2: the whole file; a negative start makes reading it throw
  it.failing('the last 99 bytes of 10', () => {
    expect(rangeOf('bytes=-99', 10)).toEqual({ start: 0, end: 9 });
  });
});
