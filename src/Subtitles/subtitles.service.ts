import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { createHash } from 'crypto';
import { readdir, readFile, stat } from 'fs/promises';
import { posix } from 'path';
import { SubtitleEntity } from '../Shared/Entity/subtitle.entity';
import { FileEntity } from '../Shared/Entity/file.entity';
import {
  getEpisode,
  getReleaseFolder,
  isSample,
} from '../Shared/Util/file-order';
import { getReleaseLabel } from '../Shared/Util/file-versions';
import {
  getVobSubPath,
  SubtitleFile,
  SubtitleFormat,
  toSubtitleFiles,
} from './subtitle-files';
import {
  decodeSubtitle,
  getSubtitleStats,
  guessLanguage,
} from './subtitle-text';
import { matchSubtitles } from './subtitle-match';
import {
  DescribedSubtitle,
  describeSubtitles,
  SubtitleToDescribe,
} from './subtitle-describe';

/** other releases' subtitles only for a video this close in length (s) */
const OTHER_RELEASE_MAX_DIFFERENCE = 2;
/** bigger "subtitles" aren't read (not subtitles) */
const MAX_TEXT_SIZE = 10 * 1024 * 1024;

const CONTENT_TYPES: Record<SubtitleFormat, string> = {
  srt: 'application/x-subrip; charset=utf-8',
  vtt: 'text/vtt; charset=utf-8',
  ass: 'text/x-ssa; charset=utf-8',
  ssa: 'text/x-ssa; charset=utf-8',
  vobsub: 'text/plain; charset=utf-8',
};

export interface SubtitleContent {
  /** a text subtitle, converted to UTF-8 */
  text?: string;
  /**
   * a file to send as it is, with range requests: Kodi reads a VobSub's .sub
   * in pieces (and gives up on it if a range comes back as the whole file)
   */
  path?: string;
  contentType: string;
}

/**
 * Subtitle files next to the videos: found by scans (sync), matched to their
 * video (subtitle-match.ts), offered per video with other releases' ones
 * (forFile), served as UTF-8 (getContent).
 */
@Injectable()
export class SubtitlesService {
  constructor(
    @InjectRepository(SubtitleEntity)
    private readonly subtitles: Repository<SubtitleEntity>,
    @InjectRepository(FileEntity)
    private readonly files: Repository<FileEntity>,
  ) {}

  /**
   * After a scan: the subtitle files it found (absolute → relative paths).
   * New and changed (size) ones are read, all of them on a full scan, gone
   * ones marked deleted (not in folders that weren't fully read); then every
   * one is matched again.
   */
  async sync(
    relativePaths: Record<string, string>,
    refresh: boolean,
    unreadFolders: string[],
  ): Promise<void> {
    const found = toSubtitleFiles(Object.keys(relativePaths));
    const rows = await this.subtitles.find();
    const byPath = new Map(rows.map((row) => [row.path, row]));
    const present = new Set(found.map((file) => file.path));

    const changed = rows.filter(
      (row) =>
        !row.deleted &&
        !present.has(row.path) &&
        !unreadFolders.some((folder) => row.path.startsWith(folder)),
    );
    changed.forEach((row) => (row.deleted = true));

    for (const file of found) {
      const row = byPath.get(file.path);
      let size: number;
      try {
        size = (await stat(file.path)).size;
      } catch (e) {
        continue;
      }
      if (
        row &&
        !row.deleted &&
        row.size === size &&
        row.format === file.format &&
        !refresh
      ) {
        continue;
      }

      const read = await this.read(file, size);
      if (!read) {
        continue;
      }
      const entity =
        row ??
        this.subtitles.create({
          path: file.path,
          fileId: null,
          match: null,
          addedAt: Date.now(),
        });
      Object.assign(entity, read, {
        relativePath: relativePaths[file.path],
        format: file.format,
        size,
        deleted: false,
      });
      changed.push(entity);
    }

    if (changed.length) {
      await this.subtitles.save(changed, { chunk: 100 });
    }
    await this.rematch();
  }

  /** what's kept of a subtitle's bytes; null if it can't be read */
  private async read(
    file: SubtitleFile,
    size: number,
  ): Promise<Partial<SubtitleEntity> | null> {
    const unread = {
      hash: null,
      encoding: null,
      cues: null,
      soundCues: null,
      textLanguage: null,
    };
    if (size > MAX_TEXT_SIZE) {
      return unread;
    }
    try {
      const bytes = await readFile(file.path);
      const hash = createHash('sha1').update(bytes).digest('hex');
      if (file.format === 'vobsub') {
        return { ...unread, hash };
      }
      const { text, encoding } = decodeSubtitle(bytes);
      const stats = getSubtitleStats(text, file.format);

      return {
        hash,
        encoding,
        cues: stats.cues,
        soundCues: stats.soundCues,
        textLanguage: guessLanguage(text),
      };
    } catch (e) {
      console.log(`reading subtitle ${file.path} failed`, e);
      return null;
    }
  }

  /**
   * Every subtitle on disk matched to its video again (after scans and title
   * re-parses: videos come and go, their parsed episodes change).
   */
  async rematch(): Promise<void> {
    const rows = await this.subtitles.find({ where: { deleted: false } });
    if (!rows.length) {
      return;
    }
    const videos = await this.files.find({
      select: { id: true, path: true, relativePath: true, info: true },
      where: { deleted: false },
    });

    const matches = matchSubtitles(rows, videos);
    const changed = rows.filter((row, i) => {
      const fileId = matches[i]?.fileId ?? null;
      const match = matches[i]?.match ?? null;
      if (row.fileId === fileId && row.match === match) {
        return false;
      }
      row.fileId = fileId;
      row.match = match;
      return true;
    });
    if (changed.length) {
      await this.subtitles.save(changed, { chunk: 100 });
    }
    const unmatched = matches.filter((match) => !match).length;
    console.log(
      `subtitles: ${rows.length} on disk, ${unmatched} without a video, ${changed.length} matched anew`,
    );
  }

  /**
   * The subtitles to offer for a video: its own, then other releases' of the
   * same episode (movie: same parsed title) in a language it has none in,
   * when that release's video is as long (±2 s: same cut, likely in sync).
   * Null if there's no such video.
   */
  async forFile(fileId: number): Promise<DescribedSubtitle[] | null> {
    const file = await this.files.findOne({ where: { id: fileId } });
    if (!file || file.deleted) {
      return null;
    }

    const others =
      file.titleId && file.duration > 0
        ? (
            await this.files.find({
              where: { titleId: file.titleId, deleted: false },
            })
          ).filter(
            (other) =>
              other.id !== file.id &&
              !isSample(other) &&
              isSameContent(file, other) &&
              other.duration > 0 &&
              Math.abs(other.duration - file.duration) <=
                OTHER_RELEASE_MAX_DIFFERENCE,
          )
        : [];

    const videos = new Map([file, ...others].map((video) => [video.id, video]));
    const rows = await this.subtitles.find({
      where: { fileId: In([...videos.keys()]), deleted: false },
      order: { id: 'ASC' },
    });
    const toDescribe = (row: SubtitleEntity): SubtitleToDescribe => {
      const video = videos.get(row.fileId);
      return {
        id: row.id,
        path: row.path,
        format: row.format as SubtitleFormat,
        hash: row.hash,
        cues: row.cues,
        soundCues: row.soundCues,
        textLanguage: row.textLanguage,
        videoPath: video.path,
        videoDuration: video.duration > 0 ? video.duration : null,
        otherRelease: video.id === file.id ? undefined : releaseLabel(video),
      };
    };

    return describeSubtitles([
      ...rows.filter((row) => row.fileId === file.id).map(toDescribe),
      ...rows.filter((row) => row.fileId !== file.id).map(toDescribe),
    ]);
  }

  /**
   * What to serve for a subtitle: text ones as UTF-8; a VobSub's .idx, or its
   * .sub when the asked name ends in .sub (Kodi asks for both), as files.
   * Null if it's gone.
   */
  async getContent(id: number, name: string): Promise<SubtitleContent | null> {
    const row = await this.subtitles.findOne({ where: { id, deleted: false } });
    if (!row) {
      return null;
    }
    try {
      if (row.format === 'vobsub') {
        if (posix.extname(name).toLowerCase() !== '.sub') {
          await stat(row.path);
          return { path: row.path, contentType: CONTENT_TYPES.vobsub };
        }
        const folder = posix.dirname(row.path);
        const subPath = posix.join(
          folder,
          getVobSubPath(row.path, await readdir(folder)),
        );
        await stat(subPath);
        return { path: subPath, contentType: 'application/octet-stream' };
      }

      return {
        text: decodeSubtitle(await readFile(row.path)).text,
        contentType: CONTENT_TYPES[row.format as SubtitleFormat],
      };
    } catch (e) {
      return null;
    }
  }
}

/** the same episode (season + number), or for files without one the same parsed title */
function isSameContent(a: FileEntity, b: FileEntity): boolean {
  const episode = getEpisode(a);
  if (episode !== undefined) {
    return getEpisode(b) === episode && (a.season ?? 0) === (b.season ?? 0);
  }
  const title = parsedTitle(a);
  return (
    getEpisode(b) === undefined && title !== '' && title === parsedTitle(b)
  );
}

function parsedTitle(file: FileEntity): string {
  try {
    return String(JSON.parse(file.info)?.title ?? '')
      .trim()
      .toLowerCase();
  } catch (e) {
    return '';
  }
}

function releaseLabel(file: FileEntity): string {
  const folder = getReleaseFolder(file.relativePath) ?? '';
  return getReleaseLabel(folder, file.fileName) || file.fileName;
}
