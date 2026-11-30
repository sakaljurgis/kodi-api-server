import { posix } from 'path';

/** VobSub = a picture-based .idx + .sub pair (Kodi only) */
export type SubtitleFormat = 'srt' | 'ass' | 'ssa' | 'vtt' | 'vobsub';

/** what scans look for (any case); a .sub only counts next to its .idx */
export const SUBTITLE_EXTENSIONS = [
  '.srt',
  '.ass',
  '.ssa',
  '.vtt',
  '.idx',
  '.sub',
];

const TEXT_FORMATS: Record<string, SubtitleFormat> = {
  '.srt': 'srt',
  '.ass': 'ass',
  '.ssa': 'ssa',
  '.vtt': 'vtt',
};

export interface SubtitleFile {
  path: string;
  format: SubtitleFormat;
}

export function isSubtitlePath(path: string): boolean {
  return SUBTITLE_EXTENSIONS.includes(posix.extname(path).toLowerCase());
}

/** a path without its extension */
export function stripExtension(path: string): string {
  const extension = posix.extname(path);
  return extension ? path.slice(0, -extension.length) : path;
}

/**
 * The subtitles among the paths a scan found: text ones as they are, a VobSub
 * pair as its .idx (only with the .sub next to it: an .idx alone is useless,
 * e.g. when the .sub is still in a .rar). A .sub without an .idx (MicroDVD
 * text, frame based) isn't supported.
 */
export function toSubtitleFiles(paths: string[]): SubtitleFile[] {
  const subs = new Set(
    paths
      .filter((path) => posix.extname(path).toLowerCase() === '.sub')
      .map((path) => stripExtension(path).toLowerCase()),
  );
  const files: SubtitleFile[] = [];
  for (const path of paths) {
    const extension = posix.extname(path).toLowerCase();
    if (TEXT_FORMATS[extension]) {
      files.push({ path, format: TEXT_FORMATS[extension] });
    } else if (
      extension === '.idx' &&
      subs.has(stripExtension(path).toLowerCase())
    ) {
      files.push({ path, format: 'vobsub' });
    }
  }

  return files;
}

/** the .sub of a VobSub pair kept as its .idx (same name, any case) */
export function getVobSubPath(idxPath: string, siblings: string[]): string {
  const base = posix.basename(stripExtension(idxPath)).toLowerCase();
  return (
    siblings.find(
      (name) =>
        posix.extname(name).toLowerCase() === '.sub' &&
        stripExtension(name).toLowerCase() === base,
    ) ?? posix.basename(stripExtension(idxPath)) + '.sub'
  );
}
