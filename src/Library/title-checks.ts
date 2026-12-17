import { FileEntity } from '../Shared/Entity/file.entity';
import { TitleEntity } from '../Shared/Entity/title.entity';
import { ArtworkEntity } from '../Shared/Entity/artwork.entity';
import { TitleTypeEnum } from '../Shared/Enum/title-type.enum';
import { getEpisode } from '../Shared/Util/file-order';
import {
  getMovieQuery,
  getTitleQuery,
  isListedFile,
  normalizeTitle,
} from '../Artwork/artwork-query';
import { TitleRule, TitleRuleKind } from '../VideoFiles/TitleRules/title-rule';

/** why a title was probably parsed wrong, with what would fix it */
export interface TitleCheck {
  /** the same as long as title and reason are: what "It's fine" remembers */
  id: string;
  text: string;
  /** suggested new name */
  rename?: string;
  /** the other title, and whether this one can just be merged into it */
  other?: number;
  merge?: boolean;
  /** it's probably this instead */
  type?: TitleTypeEnum;
}

/** movies this short (s), several of them in one title: episodes? */
const SHORT_FILM = 65 * 60;
const MIN_SHORT_FILES = 3;

/**
 * Release name words that don't belong in a title (unless TMDB's title has
 * them too: "Charlotte's Web", "A Complete Unknown").
 */
const RELEASE_WORDS = new RegExp(
  '(?<![a-z0-9])(?:' +
    [
      '[0-9]{3,4}[pi]|4k|uhd|hdr|sdr|[0-9]{1,2} ?bit',
      'web(?:[ -]?(?:dl|rip))?|blu-?ray|b[dr]rip|hdtv|hdrip|dvd(?:rip)?',
      '[xh] ?26[45]|hevc|avc|av1|xvid|divx|aac|e?ac3|dts|ddp?[0-9]|atmos',
      '(?:lt|en)?subs?|dubbed|remastered|extended|unrated|uncut|repack|proper',
      "director'?s cut|complete|box ?set|collection|featurettes?|extras|sample",
      'du[ao]l?ogy|trilogy|tetralogy|quadrilogy|pentalogy|hexalogy|anthology',
      'seasons?|sezona[si]|s[0-9]{2}(?:e[0-9]{2})?|e[0-9]{2}|episode ?[0-9]+',
      '(?:19|20)[0-9]{2}',
    ].join('|') +
    ')(?![a-z0-9])',
  'gi',
);
/** language tags: only in capitals ("En" and "Lt" are words) */
const LANGUAGE_TAGS =
  /(?<![A-Za-z0-9])(?:LT|LTU|EN|ENG|RU|RUS)(?![A-Za-z0-9])/g;
const ODD_CHARACTERS = /[_[\]{}()]|^[-–.,:&]|[-–,:&]$/g;

/** "S01E02", "1x02", "Episode 2", "2 serija" in a file name */
const EPISODE_NAME =
  /(?<![a-z0-9])(?:(?:s[0-9]{1,2} ?)?e[0-9]{2,3}|[0-9]{1,2}x[0-9]{2}|episode[ ._-]?[0-9]+|[0-9]+[ ._-]?serija)(?![a-z0-9])/i;

const ARTICLES = new Set(['the', 'a', 'an', 'and']);

interface CheckedTitle {
  title: TitleEntity;
  files: FileEntity[];
  /** its matches on TMDB: the show, or each film */
  artwork: ArtworkEntity[];
  /** without articles, "and" and spaces */
  name: string;
}

/**
 * Titles that were probably parsed wrong, by title id: the same title twice,
 * release words in the name, a name TMDB doesn't know or has otherwise, a
 * show that's a movie or the other way round. What a rule set by hand is
 * trusted. Only listed files count (no hidden ones, no samples).
 */
export function checkTitles(
  titles: TitleEntity[],
  filesByTitle: Map<number, FileEntity[]>,
  artwork: Map<string, ArtworkEntity>,
  rules: TitleRule[],
): Map<number, TitleCheck[]> {
  const checked: CheckedTitle[] = titles
    .map((title) => {
      const files = (filesByTitle.get(title.id) ?? []).filter(isListedFile);
      const keys =
        title.type === TitleTypeEnum.movie
          ? files.map((file) => getMovieQuery(file, title).key)
          : [getTitleQuery(title, files)?.key];
      return {
        title,
        files,
        artwork: [...new Set(keys)]
          .map((key) => artwork.get(key))
          .filter((row) => row),
        name: getWords(title.title).join(''),
      };
    })
    .filter(({ files }) => files.length);

  return new Map(
    checked
      .map((item): [number, TitleCheck[]] => [
        item.title.id,
        [
          ...checkTwins(item, checked),
          ...(isNamedByRule(item.title, rules) ? [] : checkName(item)),
          ...checkNotFound(item),
          ...(isTypeSetByRule(item, rules) ? [] : checkType(item)),
        ],
      ])
      .filter(([, checks]) => checks.length),
  );
}

/** another title with the same name, or that's the same on TMDB */
function checkTwins(
  item: CheckedTitle,
  all: CheckedTitle[],
): (TitleCheck | null)[] {
  const ids = new Set(matchesOf(item).map((row) => row.tmdbId));

  return all
    .filter((other) => other !== item)
    .map((other) => {
      const sameType = other.title.type === item.title.type;
      const sameMatch = sameType
        ? matchesOf(other).find((row) => ids.has(row.tmdbId))
        : undefined;
      // "Descendants" and "The Descendants": TMDB knows they're two films
      const twoFilms =
        sameType && !sameMatch && ids.size && matchesOf(other).length;
      const sameName = item.name && item.name === other.name && !twoFilms;
      if (!sameMatch && !sameName) {
        return null;
      }

      const name = `“${other.title.title}”`;
      return {
        id: checkId(item, 'twin', `${other.title.type} ${other.title.title}`),
        text: !sameType
          ? `Same name as the ${other.title.type} ${name}`
          : sameName
            ? `Same name as ${name}`
            : `Same on TMDB as ${name}: ${describe(sameMatch)}`,
        other: other.title.id,
        // not a whole franchise into one of its films
        merge: sameType && item.artwork.length <= 1,
      };
    })
    .filter((check) => check);
}

/** release words in the name, or a name that isn't TMDB's */
function checkName(item: CheckedTitle): TitleCheck[] {
  const { title } = item.title;
  const matches = matchesOf(item);
  const known = new Set(matches.flatMap((row) => getWords(row.tmdbTitle)));
  const leftovers = [RELEASE_WORDS, LANGUAGE_TAGS, ODD_CHARACTERS]
    .flatMap((pattern) => [...title.matchAll(pattern)])
    .filter(([text]) => {
      const words = getWords(text);
      return !words.length || !words.every((word) => known.has(word));
    })
    .sort((a, b) => a.index - b.index);

  if (leftovers.length) {
    const texts = [...new Set(leftovers.map(([text]) => text))];
    // a title ends where the release words start
    const clean = title
      .slice(0, leftovers[0].index)
      .replace(/[\s\-–,:&]+$/, '');
    return [
      {
        id: checkId(item, 'name', texts.join(' ')),
        text: `Doesn't look like part of the name: ${texts
          .map((text) => `“${text}”`)
          .join(', ')}`,
        rename: clean || undefined,
      },
    ];
  }

  // picked by hand: the match is right, whatever it's called
  if (!matches.length || matches.some((row) => row.manual || fits(item, row))) {
    return [];
  }

  return [
    {
      id: checkId(item, 'tmdb', String(matches[0].tmdbId)),
      text: `TMDB calls it ${describe(matches[0])}`,
      rename: matches.length === 1 ? matches[0].tmdbTitle : undefined,
    },
  ];
}

/**
 * The match's name is the title's, longer ("Police Academy" for "Police
 * Academy 2: Their First Assignment") or with a word in six different ("…
 * Climbed Out of the Window"), or the film's in the file name (a franchise:
 * "007 James Bond" has "Goldfinger").
 */
function fits(item: CheckedTitle, row: ArtworkEntity): boolean {
  const words = getWords(row.tmdbTitle);
  const titleWords = getWords(item.title.title);
  const others = titleWords.filter((word) => !words.includes(word));

  return (
    item.name === words.join('') ||
    others.length * 6 <= titleWords.length ||
    (item.artwork.length > 1 && getWords(row.query).join('') === words.join(''))
  );
}

function checkNotFound(item: CheckedTitle): TitleCheck[] {
  return item.artwork
    .filter((row) => !row.tmdbId && !row.manual)
    .map((row) => ({
      id: checkId(item, 'not found', row.key),
      text: `Nothing found on TMDB for “${row.query}”${
        row.year ? ` (${row.year})` : ''
      }`,
    }));
}

function checkType(item: CheckedTitle): TitleCheck[] {
  const { files } = item;
  const id = checkId(item, 'type', '');

  if (item.title.type === TitleTypeEnum.show) {
    return files.some((file) => getEpisode(file) !== undefined)
      ? []
      : [
          {
            id,
            text: 'No episode numbers: a movie?',
            type: TitleTypeEnum.movie,
          },
        ];
  }

  const episodes = files.filter((file) => EPISODE_NAME.test(file.fileName));
  const short = files.filter(
    (file) => file.duration > 0 && file.duration < SHORT_FILM,
  );
  if (!episodes.length && short.length < MIN_SHORT_FILES) {
    return [];
  }

  return [
    {
      id,
      text: episodes.length
        ? 'Episode numbers in the file names: a show?'
        : `${short.length} files shorter than a film: a show?`,
      type: TitleTypeEnum.show,
    },
  ];
}

function isNamedByRule(title: TitleEntity, rules: TitleRule[]): boolean {
  return rules.some((rule) => sameText(rule.title, title.title));
}

function isTypeSetByRule(item: CheckedTitle, rules: TitleRule[]): boolean {
  return rules.some(
    (rule) =>
      rule.type === item.title.type &&
      (rule.kind === TitleRuleKind.path
        ? item.files.some(
            (file) =>
              file.relativePath === rule.match ||
              file.relativePath.startsWith(rule.match + '/'),
          )
        : sameText(rule.title ?? rule.match, item.title.title)),
  );
}

const sameText = (a: string | undefined, b: string) =>
  a?.toLowerCase() === b.toLowerCase();

const matchesOf = (item: CheckedTitle) =>
  item.artwork.filter((row) => row.tmdbId);

const describe = (row: ArtworkEntity) =>
  `“${row.tmdbTitle}”${row.tmdbYear ? ` (${row.tmdbYear})` : ''}`;

/** "The Pope's Exorcist" → popes, exorcist; "Zootopia+" isn't "Zootopia" */
function getWords(text: string): string[] {
  return normalizeTitle(
    (text ?? '').replace(/['’‘`]/g, '').replace(/\+/g, ' plus '),
  )
    .split(' ')
    .filter((word) => word && !ARTICLES.has(word));
}

function checkId(item: CheckedTitle, reason: string, what: string): string {
  const { type, title } = item.title;
  return [type, title, reason, what].join('|').toLowerCase();
}
