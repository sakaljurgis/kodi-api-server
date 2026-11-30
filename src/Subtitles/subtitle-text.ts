import { SubtitleFormat } from './subtitle-files';

export interface DecodedSubtitle {
  text: string;
  /** what the bytes were in */
  encoding: string;
}

export interface SubtitleStats {
  /** subtitle lines shown */
  cues: number;
  /** cues with a sound description: "(Music playing)", "[door closes]", ♪ */
  soundCues: number;
}

const UTF8 = new TextDecoder('utf-8', { fatal: true });

/**
 * Subtitle bytes as text: UTF-8/16 by their BOM, else UTF-8 if they're valid
 * UTF-8, else the old Windows code pages subtitle sites use here: 1251
 * (Cyrillic) when most letters come out Cyrillic, else 1257 (Baltic, e.g.
 * Lithuanian). Without the BOM.
 */
export function decodeSubtitle(bytes: Buffer): DecodedSubtitle {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return { text: decode('utf-8', bytes.subarray(3)), encoding: 'utf-8' };
  }
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return {
      text: decode('utf-16le', bytes.subarray(2)),
      encoding: 'utf-16le',
    };
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return {
      text: decode('utf-16be', bytes.subarray(2)),
      encoding: 'utf-16be',
    };
  }
  try {
    return { text: UTF8.decode(bytes), encoding: 'utf-8' };
  } catch (e) {
    // not UTF-8
  }
  const cyrillic = decode('windows-1251', bytes);
  const letters = cyrillic.match(/\p{L}/gu)?.length ?? 0;
  const cyrillicLetters = cyrillic.match(/[Ѐ-ӿ]/g)?.length ?? 0;
  return cyrillicLetters > letters * 0.5
    ? { text: cyrillic, encoding: 'windows-1251' }
    : { text: decode('windows-1257', bytes), encoding: 'windows-1257' };
}

function decode(encoding: string, bytes: Uint8Array): string {
  return new TextDecoder(encoding).decode(bytes);
}

/** a cue's text that's (only or mostly) a sound description */
const SOUND = /^\s*-?\s*[[(][^\])]*[\])]|♪/m;

/** cues and sound cues of a text subtitle */
export function getSubtitleStats(
  text: string,
  format: SubtitleFormat,
): SubtitleStats {
  const texts =
    format === 'ass' || format === 'ssa' ? assTexts(text) : cueTexts(text);

  return {
    cues: texts.length,
    soundCues: texts.filter((cue) => SOUND.test(cue)).length,
  };
}

/** SRT / WebVTT: blocks with a "start --> end" line, the text after it */
function cueTexts(text: string): string[] {
  const texts: string[] = [];
  for (const block of text.split(/\r?\n[ \t]*\r?\n/)) {
    const timing = /-->[^\n]*\n?/.exec(block);
    if (timing) {
      texts.push(
        block.slice(timing.index + timing[0].length).replace(/<[^>]*>/g, ''),
      );
    }
  }

  return texts;
}

/** ASS / SSA: "Dialogue:" lines, the text after the 9th comma, style tags out */
function assTexts(text: string): string[] {
  return text
    .split(/\r?\n/)
    .filter((line) => /^Dialogue:/i.test(line))
    .map((line) =>
      line
        .split(',')
        .slice(9)
        .join(',')
        .replace(/\{[^}]*\}/g, '')
        .replace(/\\N/gi, '\n'),
    );
}

/** words that make up a good share of any English dialogue, rare in other languages */
const ENGLISH_WORDS = new Set([
  'the',
  'you',
  'and',
  'that',
  'what',
  'this',
  'is',
  'it',
  'to',
  'of',
  "it's",
  "don't",
  "i'm",
]);

/**
 * The subtitle's language from its letters/words (ISO 639-1) when its name
 * doesn't say: Cyrillic (ru / uk), Lithuanian, Latvian, Polish, Czech,
 * English; null when it can't tell (e.g. Scandinavian ones).
 */
export function guessLanguage(text: string): string | null {
  const lower = text.toLowerCase();
  const count = (pattern: RegExp) => lower.match(pattern)?.length ?? 0;
  const letters = count(/\p{L}/gu);
  if (letters < 200) {
    return null;
  }

  const cyrillic = count(/[Ѐ-ӿ]/g);
  if (cyrillic > letters * 0.3) {
    return count(/[іїєґ]/g) > cyrillic * 0.01 ? 'uk' : 'ru';
  }
  // letters only one of these languages has
  if (count(/[ėįų]/g) > letters * 0.003) {
    return 'lt';
  }
  if (count(/[āēīņļķģ]/g) > letters * 0.005) {
    return 'lv';
  }
  if (count(/[łśźż]/g) > letters * 0.005) {
    return 'pl';
  }
  if (count(/[ěřů]/g) > letters * 0.005) {
    return 'cs';
  }

  const words = lower.match(/[a-z']+/g) ?? [];
  const english = words.filter((word) => ENGLISH_WORDS.has(word)).length;
  return words.length > 100 && english > words.length * 0.12 ? 'en' : null;
}
