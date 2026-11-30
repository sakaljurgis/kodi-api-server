import { posix } from 'path';
import { parseRelativePath } from '../VideoFiles/Update/TitleParser/title-parser';
import { getReleaseFolder } from '../Shared/Util/file-order';
import { stripExtension } from './subtitle-files';

/**
 * How a subtitle was matched to its video, the first rule that finds one:
 * - name: next to it, named after it (`Video.srt`, `Video.en.srt`, `Video.English.SDH.srt`)
 * - subs-folder: the same in a Subs/Subtitles folder next to it (`Subs/Video.srt`)
 * - video-folder: in a folder named after it (`Subs/Video/2_English.srt`, RARBG)
 * - episode: the same season + episode (parsed from its name or folders) in the same release folder
 * - movie: the release folder has one video (samples aside), so it's that one's
 */
export type SubtitleMatch =
  | 'name'
  | 'subs-folder'
  | 'video-folder'
  | 'episode'
  | 'movie';

export interface VideoToMatch {
  id: number;
  path: string;
  relativePath: string;
  /** files.info: what the parser found, {title, season?, episode?} JSON */
  info: string | null;
}

export interface SubtitleToMatch {
  path: string;
  relativePath: string;
}

export interface FoundMatch {
  fileId: number;
  match: SubtitleMatch;
}

/** folders subtitles are kept in next to the videos */
const SUBS_FOLDER = /^(subs?|subtitles?|vobsubs?)$/i;

/** what can follow a video's name in its subtitle's name (`Video.en`, `Video_eng`) */
const NAME_SEPARATOR = /[._\- ]/;

interface Video extends VideoToMatch {
  stem: string;
  sample: boolean;
  season?: number;
  episode?: number;
}

/** each subtitle's video, null when no rule finds one */
export function matchSubtitles(
  subtitles: SubtitleToMatch[],
  videosToMatch: VideoToMatch[],
): (FoundMatch | null)[] {
  const videos = videosToMatch.map(toVideo);
  const byFolder = groupBy(videos, (video) => posix.dirname(video.path));
  const byRelease = groupBy(videos, (video) => getRelease(video));

  return subtitles.map((subtitle) => matchOne(subtitle, byFolder, byRelease));
}

function matchOne(
  subtitle: SubtitleToMatch,
  byFolder: Map<string, Video[]>,
  byRelease: Map<string, Video[]>,
): FoundMatch | null {
  const folder = posix.dirname(subtitle.path);
  const parent = posix.dirname(folder);
  const stem = posix.basename(stripExtension(subtitle.path));
  const found = (video: Video | undefined, match: SubtitleMatch) =>
    video ? { fileId: video.id, match } : null;

  const named = findByName(byFolder.get(folder), stem);
  if (named) {
    return found(named, 'name');
  }

  const inSubsFolder = SUBS_FOLDER.test(posix.basename(folder));
  if (inSubsFolder) {
    const video = findByName(byFolder.get(parent), stem);
    if (video) {
      return found(video, 'subs-folder');
    }
  }

  // Subs/<video>/2_English.srt (or <video>/en.srt next to it)
  const folderName = posix.basename(folder).toLowerCase();
  const candidates = [
    ...(byFolder.get(parent) ?? []),
    ...(SUBS_FOLDER.test(posix.basename(parent))
      ? byFolder.get(posix.dirname(parent)) ?? []
      : []),
  ];
  const inVideoFolder = candidates.find(
    (video) => video.stem.toLowerCase() === folderName,
  );
  if (inVideoFolder) {
    return found(inVideoFolder, 'video-folder');
  }

  const release = getRelease(subtitle);
  const releaseVideos = (release && byRelease.get(release)) || [];
  const mainVideos = releaseVideos.filter((video) => !video.sample);
  const parsed = parseRelativePath(subtitle.relativePath).info;
  if (parsed.episode !== undefined) {
    const sameEpisode = mainVideos.filter(
      (video) =>
        video.episode === parsed.episode &&
        (parsed.season === undefined || video.season === parsed.season),
    );
    if (sameEpisode.length) {
      return found(nearest(sameEpisode, subtitle.path), 'episode');
    }
  }

  return mainVideos.length === 1 ? found(mainVideos[0], 'movie') : null;
}

/**
 * The video whose name the subtitle's name is or starts with (then a
 * separator); the longest such name (`Movie.Extended` before `Movie`).
 */
function findByName(
  videos: Video[] | undefined,
  stem: string,
): Video | undefined {
  const name = stem.toLowerCase();
  return (videos ?? [])
    .filter((video) => {
      const videoName = video.stem.toLowerCase();
      return (
        name === videoName ||
        (name.startsWith(videoName) &&
          NAME_SEPARATOR.test(name.charAt(videoName.length)))
      );
    })
    .sort((a, b) => b.stem.length - a.stem.length)[0];
}

/** of several videos, the one sharing the longest folder path with the subtitle */
function nearest(videos: Video[], path: string): Video {
  const shared = (video: Video) => {
    const a = posix.dirname(video.path).split('/');
    const b = posix.dirname(path).split('/');
    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) {
      i++;
    }
    return i;
  };

  return [...videos].sort((a, b) => shared(b) - shared(a))[0];
}

/** media folder + release folder; undefined for a file not in a folder */
function getRelease(file: SubtitleToMatch): string | undefined {
  const folder = getReleaseFolder(file.relativePath);
  if (!folder || !file.path.endsWith(file.relativePath)) {
    return undefined;
  }

  return file.path.slice(0, -file.relativePath.length) + folder;
}

function toVideo(video: VideoToMatch): Video {
  let info: { season?: unknown; episode?: unknown } = {};
  try {
    info = JSON.parse(video.info ?? '{}') ?? {};
  } catch (e) {
    // no parsed info
  }
  const fileName = posix.basename(video.path);

  return {
    ...video,
    stem: stripExtension(fileName),
    sample: /\bsample\b/i.test(fileName),
    season: typeof info.season === 'number' ? info.season : undefined,
    episode: typeof info.episode === 'number' ? info.episode : undefined,
  };
}

function groupBy<T>(
  items: T[],
  key: (item: T) => string | undefined,
): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    if (k === undefined) {
      continue;
    }
    const group = groups.get(k);
    if (group) {
      group.push(item);
    } else {
      groups.set(k, [item]);
    }
  }

  return groups;
}
