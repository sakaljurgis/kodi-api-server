import { Injectable } from '@nestjs/common';
import { configService } from '../../../config/config.service';
import { VideoFilesConfig } from '../../../config/video-files.config';
import { spawn } from 'child_process';
import { readdir } from 'fs/promises';
import { SUBTITLE_EXTENSIONS } from '../../../Subtitles/subtitle-files';

export interface ScanResult {
  paths: string[];
  /** needed for title/season parsing */
  pathToRelPath: Record<string, string>;
  /**
   * media folders (with a trailing slash) that couldn't be read, or not all
   * of it: a file not found there isn't necessarily gone
   */
  unreadFolders: string[];
}

@Injectable()
export class VideoFilesScannerService {
  private readonly config: VideoFilesConfig;

  constructor() {
    this.config = configService.getVideoFilesConfig();
  }

  /** video and subtitle files in the media folders (see isSubtitlePath) */
  public async scanFsForVideoFiles(): Promise<ScanResult> {
    const result: ScanResult = {
      paths: [],
      pathToRelPath: {},
      unreadFolders: [],
    };
    for (const videoFilesFolder of this.config.getVideoFilesFolders()) {
      const folder = videoFilesFolder.endsWith('/')
        ? videoFilesFolder
        : videoFilesFolder + '/';
      const { paths, problem } = await this.scanFolder(folder);
      for (const path of paths) {
        result.paths.push(path);
        result.pathToRelPath[path] = path.slice(folder.length);
      }
      if (problem) {
        console.error(
          `file scan: ${folder} not fully read, files not found there are kept: ${problem}`,
        );
        result.unreadFolders.push(folder);
      }
    }

    return result;
  }

  /** what could be found, and why that may not be everything */
  private async scanFolder(
    folder: string,
  ): Promise<{ paths: string[]; problem: string | null }> {
    const { paths, problem } = await this.find(folder);
    if (paths.length || problem) {
      return { paths, problem };
    }

    // the mount point of a disk that isn't there is an empty folder
    const entries = await readdir(folder).catch(() => []);

    return { paths, problem: entries.length ? null : 'empty, not mounted?' };
  }

  private find(
    folder: string,
  ): Promise<{ paths: string[]; problem: string | null }> {
    return new Promise((resolve) => {
      // videos as before (lower case only), subtitles in any case
      const findOptions = [
        folder,
        ...this.config
          .getVideoFilesExt()
          .map((ext) => ['-name', '*' + ext])
          .concat(SUBTITLE_EXTENSIONS.map((ext) => ['-iname', '*' + ext]))
          .flatMap((test, i) => (i ? ['-o', ...test] : test)),
      ];

      const objCommand = spawn('find', findOptions);

      let output = '';
      let errors = '';

      // (decoded by the stream: a letter can be split between two chunks)
      objCommand.stdout.setEncoding('utf8').on('data', (data) => {
        output += data;
      });

      objCommand.stderr.setEncoding('utf8').on('data', (data) => {
        errors += data;
      });

      objCommand.on('error', (error) => {
        resolve({ paths: [], problem: error.message });
      });

      objCommand.on('close', (code) => {
        resolve({
          paths: output.split('\n').filter((item) => item),
          problem:
            errors.trim().slice(0, 500) ||
            (code ? `find exited ${code}` : null),
        });
      });
    });
  }
}
