import { Injectable } from '@nestjs/common';
import { configService } from '../../../config/config.service';
import { VideoFilesConfig } from '../../../config/video-files.config';
import { spawn } from 'child_process';
import { SUBTITLE_EXTENSIONS } from '../../../Subtitles/subtitle-files';

@Injectable()
export class VideoFilesScannerService {
  private readonly config: VideoFilesConfig;

  constructor() {
    this.config = configService.getVideoFilesConfig();
  }

  /** video and subtitle files in the media folders (see isSubtitlePath) */
  public async scanFsForVideoFiles(): Promise<
    [paths: string[], pathToRelPath: Record<string, string>]
  > {
    let filesInFs = [];
    let pathToRelPath = {}; //needed for title/season parsing
    for (const videoFilesFolder of this.config.getVideoFilesFolders()) {
      const [paths, relPaths] = await this.scanFolderForVideoFiles(
        videoFilesFolder,
      ).catch(() => [[], {}]);
      filesInFs = filesInFs.concat(paths);
      pathToRelPath = Object.assign(pathToRelPath, relPaths);
    }

    return [filesInFs, pathToRelPath];
  }

  private scanFolderForVideoFiles(
    path: string,
  ): Promise<[paths: string[], pathToRelPath: Record<string, string>]> {
    return new Promise((resolve, reject) => {
      if (path.slice(-1) !== '/') {
        path += '/';
      }

      // videos as before (lower case only), subtitles in any case
      const findOptions = [
        path,
        ...this.config
          .getVideoFilesExt()
          .map((ext) => ['-name', '*' + ext])
          .concat(SUBTITLE_EXTENSIONS.map((ext) => ['-iname', '*' + ext]))
          .flatMap((test, i) => (i ? ['-o', ...test] : test)),
      ];

      const objCommand = spawn('find', findOptions);

      let strList = '';

      objCommand.stdout.on('data', (data) => {
        strList = strList + data;
      });

      objCommand.stderr.on('data', (data) => {
        reject(`stderr: ${data}`);
      });

      objCommand.on('close', (code) => {
        if (code !== 0) {
          reject(`rejected ${code}`);
          return;
        }
        const arrList = strList.split('\n').filter((item) => item);
        const objList = {};
        for (const filePath of arrList) {
          objList[filePath] = filePath.replace(path, '');
        }

        resolve([arrList, objList]);
      });
    });
  }
}
