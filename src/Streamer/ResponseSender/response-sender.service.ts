import { Response } from 'express';
import { ReadStream } from 'fs';
import { pipeline } from 'stream';
import { Injectable } from '@nestjs/common';
import { logFailure } from '../../Shared/Util/in-background';

@Injectable()
export class ResponseSenderService {
  send(
    response: Response,
    status: number,
    headers: Record<string, string>,
    readable: ReadStream | null = null,
  ): void {
    // the player disconnected before it got anything (pipeline would refuse to
    // start and leave the file open)
    if (response.destroyed) {
      readable?.destroy();
      return;
    }

    response.writeHead(status, headers);
    if (!readable) {
      response.end();
      return;
    }

    // unlike pipe(), closes the file when the player disconnects (on every seek
    // and stop), and the connection when the file can't be read any further
    pipeline(readable, response, (error) => {
      // the player disconnected
      if (!error || error.code === 'ERR_STREAM_PREMATURE_CLOSE') {
        return;
      }
      logFailure(`streaming ${readable.path ?? 'a torrent file'}`, error);
    });
  }
}
