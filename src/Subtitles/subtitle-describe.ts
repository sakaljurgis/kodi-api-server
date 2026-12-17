import { posix } from 'path';
import { SubtitleFormat, stripExtension } from './subtitle-files';

/** sdh: with sound descriptions ("(Music playing)"); forced: only the foreign-language lines */
export type SubtitleKind = 'full' | 'sdh' | 'forced';

export interface SubtitleToDescribe {
  id: number;
  path: string;
  format: SubtitleFormat;
  hash: string | null;
  cues: number | null;
  soundCues: number | null;
  textLanguage: string | null;
  /** the video it was matched to: its path (the subtitle's name is read after it) and duration (s) */
  videoPath: string;
  videoDuration: number | null;
  /** from another release of the same episode/movie: that release's label */
  otherRelease?: string;
}

export interface DescribedSubtitle {
  id: number;
  format: SubtitleFormat;
  /** ISO 639-1; null = unknown */
  language: string | null;
  kind: SubtitleKind;
  /** "English SDH", "Lithuanian · from 1080p · BluRay — RARBG" */
  label: string;
  /**
   * For the url's last part: Kodi names a subtitle given by url from it
   * (Kodi 21 Util.cpp GetExternalStreamDetailsFromFilename: split on " .-",
   * from the end a language code and the flags none/default/forced, the rest
   * + "External" is the name): `SDH.en.srt`, `en.forced.srt`,
   * `from.1080p.BluRay.RARBG.lt.srt`; a VobSub's ends in .idx.
   */
  fileName: string;
  /** the label of the other release it's from */
  otherRelease: string | null;
}

/** ISO 639-1 → English name, then the other names/codes subtitle file names use */
const LANGUAGES: [string, string, ...string[]][] = [
  ['en', 'English', 'eng'],
  ['lt', 'Lithuanian', 'lit', 'liet', 'lietuviu', 'lietuvių'],
  ['ru', 'Russian', 'rus', 'русский'],
  ['lv', 'Latvian', 'lav', 'latviesu', 'latviešu'],
  ['et', 'Estonian', 'est', 'eesti'],
  ['pl', 'Polish', 'pol', 'polski'],
  ['uk', 'Ukrainian', 'ukr'],
  ['be', 'Belarusian', 'bel'],
  ['de', 'German', 'ger', 'deu', 'deutsch'],
  ['fr', 'French', 'fre', 'fra', 'francais', 'français'],
  ['es', 'Spanish', 'spa', 'espanol', 'español', 'castellano'],
  ['it', 'Italian', 'ita', 'italiano'],
  ['pt', 'Portuguese', 'por', 'portugues', 'português'],
  ['nl', 'Dutch', 'dut', 'nld', 'nederlands'],
  ['sv', 'Swedish', 'swe', 'svenska'],
  ['da', 'Danish', 'dan', 'dansk'],
  ['no', 'Norwegian', 'nor', 'nob', 'nb', 'norsk'],
  ['fi', 'Finnish', 'fin', 'suomi'],
  ['is', 'Icelandic', 'ice', 'isl', 'islenska'],
  ['cs', 'Czech', 'cze', 'ces'],
  ['sk', 'Slovak', 'slo', 'slk'],
  ['hu', 'Hungarian', 'hun', 'magyar'],
  ['ro', 'Romanian', 'rum', 'ron'],
  ['bg', 'Bulgarian', 'bul'],
  ['hr', 'Croatian', 'hrv'],
  ['sr', 'Serbian', 'srp'],
  ['sl', 'Slovenian', 'slv'],
  ['el', 'Greek', 'gre', 'ell'],
  ['tr', 'Turkish', 'tur'],
  ['he', 'Hebrew', 'heb'],
  ['ar', 'Arabic', 'ara'],
  ['zh', 'Chinese', 'chi', 'zho'],
  ['ja', 'Japanese', 'jpn'],
  ['ko', 'Korean', 'kor'],
  ['th', 'Thai', 'tha'],
  ['vi', 'Vietnamese', 'vie'],
  ['id', 'Indonesian', 'ind'],
  ['hi', 'Hindi', 'hin'],
];

const LANGUAGE_NAMES = new Map(LANGUAGES.map(([code, name]) => [code, name]));

const LANGUAGE_TOKENS = new Map<string, string>();
for (const [code, name, ...others] of LANGUAGES) {
  for (const token of [code, name, ...others]) {
    LANGUAGE_TOKENS.set(token.toLowerCase(), code);
  }
}
// in subtitle names "hi" is "hearing impaired" (SDH_TOKENS), not Hindi
LANGUAGE_TOKENS.delete('hi');

const FORCED_TOKENS = new Set(['forced', 'foreign']);
const SDH_TOKENS = new Set(['sdh', 'hi', 'cc', 'hoh', 'hearing', 'impaired']);
/** words that say nothing about the subtitle (skipped, not the end of its name's tags) */
const NEUTRAL_TOKENS = new Set(['default', 'full', 'none', 'subs', 'sub']);

/** fewer cues a minute than this = only the foreign-language lines (forced) */
const FORCED_CUES_PER_MINUTE = 2;
/**
 * A subtitle is SDH when clearly more of its cues are sound descriptions than
 * of its plainest same-language sibling's: twice the share and 1 point more,
 * or 3 points more (the library's 53 plain/SDH pairs: plain 0–4.5%, SDH
 * 1.6–15%, e.g. 0 vs 1.6%, 4.5 vs 8.6%), and a few at least.
 */
function isMoreSound(share: number, plainest: number): boolean {
  return (
    (share >= plainest * 2 && share >= plainest + 0.01) ||
    share >= plainest + 0.03
  );
}
const SDH_MIN_SOUND_CUES = 5;

interface NameInfo {
  language: string | null;
  forced: boolean;
  sdh: boolean;
}

/**
 * Language and flags from the subtitle's name after its video's name
 * (`Video.English.SDH.srt`, `2_English.srt`, `english.idx`), read from the
 * end, up to the first word that's none of them (so the "It" in
 * "Show.S01E01.It.Begins.720p" doesn't count as Italian).
 */
export function readSubtitleName(path: string, videoPath: string): NameInfo {
  const stem = posix.basename(stripExtension(path));
  const videoStem = posix.basename(stripExtension(videoPath));
  const rest = stem.toLowerCase().startsWith(videoStem.toLowerCase())
    ? stem.slice(videoStem.length)
    : stem;
  const info: NameInfo = { language: null, forced: false, sdh: false };
  const tokens = rest
    .toLowerCase()
    .split(/[._\-\s()[\]]+/)
    .filter(Boolean);
  for (const token of tokens.reverse()) {
    if (FORCED_TOKENS.has(token)) {
      info.forced = true;
    } else if (SDH_TOKENS.has(token)) {
      info.sdh = true;
    } else if (!info.language && LANGUAGE_TOKENS.has(token)) {
      info.language = LANGUAGE_TOKENS.get(token);
    } else if (!NEUTRAL_TOKENS.has(token)) {
      break;
    }
  }

  return info;
}

/**
 * The subtitles to offer for one video, its own first: language (name, else
 * guessed from the text), kind, label, the url's file name. A copy of one
 * already offered (same bytes) is left out, and so are other releases'
 * subtitles in a language the video has its own in.
 *
 * Kind: forced = the name says so or very few cues for the video's length;
 * SDH = the name says so or, of the same video's subtitles in one language,
 * clearly more sound descriptions than the plainest (one alone isn't marked:
 * plain subtitles have up to ~5% of them too, e.g. song lyrics).
 */
export function describeSubtitles(
  subtitles: SubtitleToDescribe[],
): DescribedSubtitle[] {
  const seen = new Set<string>();
  const unique = subtitles.filter((subtitle) => {
    if (!subtitle.hash) {
      return true;
    }
    if (seen.has(subtitle.hash)) {
      return false;
    }
    seen.add(subtitle.hash);
    return true;
  });

  const read = unique.map((subtitle) => {
    const name = readSubtitleName(subtitle.path, subtitle.videoPath);
    return {
      subtitle,
      language: name.language ?? subtitle.textLanguage ?? null,
      forced: name.forced || isSparse(subtitle),
      sdh: name.sdh,
      share: subtitle.cues > 0 ? (subtitle.soundCues ?? 0) / subtitle.cues : 0,
    };
  });

  // SDH by comparing a video's same-language subtitles
  const groups = new Map<string, typeof read>();
  for (const item of read.filter((item) => !item.forced && !item.sdh)) {
    const key = `${item.subtitle.videoPath}|${item.language}`;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  for (const group of groups.values()) {
    if (group.length < 2) {
      continue;
    }
    const plainest = Math.min(...group.map((item) => item.share));
    for (const item of group) {
      item.sdh =
        isMoreSound(item.share, plainest) &&
        (item.subtitle.soundCues ?? 0) >= SDH_MIN_SOUND_CUES;
    }
  }

  const ownLanguages = new Set(
    read
      .filter((item) => !item.subtitle.otherRelease)
      .map((item) => item.language),
  );
  const kindOrder: SubtitleKind[] = ['full', 'sdh', 'forced'];

  return read
    .filter(
      (item) => !item.subtitle.otherRelease || !ownLanguages.has(item.language),
    )
    .map((item): DescribedSubtitle => {
      const kind: SubtitleKind = item.forced
        ? 'forced'
        : item.sdh
          ? 'sdh'
          : 'full';
      const otherRelease = item.subtitle.otherRelease ?? null;
      return {
        id: item.subtitle.id,
        format: item.subtitle.format,
        language: item.language,
        kind,
        label: getLabel(item.language, kind, otherRelease),
        fileName: getFileName(
          item.language,
          kind,
          otherRelease,
          item.subtitle.format,
        ),
        otherRelease,
      };
    })
    .sort(
      (a, b) =>
        Number(Boolean(a.otherRelease)) - Number(Boolean(b.otherRelease)) ||
        languageName(a.language).localeCompare(languageName(b.language)) ||
        kindOrder.indexOf(a.kind) - kindOrder.indexOf(b.kind) ||
        a.id - b.id,
    );
}

function isSparse(subtitle: SubtitleToDescribe): boolean {
  if (subtitle.cues === null) {
    return false;
  }
  return subtitle.videoDuration > 0
    ? subtitle.cues < (FORCED_CUES_PER_MINUTE * subtitle.videoDuration) / 60
    : subtitle.cues < 50;
}

function languageName(language: string | null): string {
  return language
    ? (LANGUAGE_NAMES.get(language) ?? language.toUpperCase())
    : 'Unknown';
}

function getLabel(
  language: string | null,
  kind: SubtitleKind,
  otherRelease: string | null,
): string {
  const kindLabel = { full: '', sdh: ' SDH', forced: ' (forced)' }[kind];
  return (
    languageName(language) +
    kindLabel +
    (otherRelease ? ` · from ${otherRelease}` : '')
  );
}

function getFileName(
  language: string | null,
  kind: SubtitleKind,
  otherRelease: string | null,
  format: SubtitleFormat,
): string {
  const words = [
    // tags only (resolution, source, codec, group): Kodi would take an "LT"
    // there for the language when the subtitle's own is unknown
    ...(otherRelease
      ? [
          'from',
          ...otherRelease
            .split(/[^A-Za-z0-9]+/)
            .filter((word) => /\d/.test(word) || word.length > 3),
        ]
      : []),
    ...(kind === 'sdh' ? ['SDH'] : []),
    ...(language ? [language] : []),
    ...(kind === 'forced' ? ['forced'] : []),
  ];

  return (
    (words.length ? words.join('.') : 'subtitle') +
    '.' +
    (format === 'vobsub' ? 'idx' : format)
  );
}
