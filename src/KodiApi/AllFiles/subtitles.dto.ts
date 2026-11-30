import { SubtitleKind } from '../../Subtitles/subtitle-describe';
import { SubtitleFormat } from '../../Subtitles/subtitle-files';

/** a subtitle players can add to a file (plain JSON, not the Kodi menu protocol) */
export interface SubtitleDto {
  id: number;
  /**
   * server-relative (`/api/all/subtitle/<id>/<name>`), UTF-8; the name tells
   * Kodi the language and kind (`SDH.en.srt`, `en.forced.srt`)
   */
  url: string;
  /** VobSub only: its .sub half (Kodi pairs it with url's .idx); players without VobSub skip these */
  subUrl?: string;
  format: SubtitleFormat;
  /** ISO 639-1; null = unknown */
  language: string | null;
  /** sdh: with sound descriptions; forced: only the foreign-language lines */
  kind: SubtitleKind;
  /** "English SDH", "Lithuanian · from 1080p · BluRay — RARBG" */
  label: string;
  /** the other release (same episode/movie, same length) it's from; null = the file's own */
  otherRelease: string | null;
}

export interface SubtitlesDto {
  fileId: number;
  /** own first (by language, full / SDH / forced), then other releases' */
  subtitles: SubtitleDto[];
}
