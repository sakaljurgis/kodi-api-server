/** a chapter as kept in files.chapters, in seconds */
export interface Chapter {
  start: number;
  end: number;
  title: string;
}

/** a part players can offer to skip (Up Next's skip_segments) */
export interface SkipSegment {
  kind: 'intro' | 'recap';
  start: number;
  end: number;
}

/**
 * Which chapters are what, set by hand on /library for files whose chapter
 * names don't say (files.chapter_roles): a position, 1 = the first chapter,
 * -1 = the last. A kind set here isn't taken from the names.
 */
export interface ChapterRoles {
  intro?: number;
  recap?: number;
  credits?: number;
}

type MarkerKind = keyof ChapterRoles;
const KINDS: MarkerKind[] = ['intro', 'recap', 'credits'];
/** more than any file has; keeps a typo out of the db */
const MAX_POSITION = 99;

/** what a file's chapters mark, for players */
export interface ChapterMarkers {
  /** intros and recaps, in order */
  skip: SkipSegment[];
  /** where the end credits start (s); null if not marked */
  creditsAt: number | null;
}

/**
 * Whole chapter names (after a "2. " numbering), any case. Names that only
 * contain them don't count: Elementary has a 400 s scene called "Holmes and
 * Watson check out the crime scene, Opening Credits".
 */
const NAMES = {
  intro:
    /^(intro|opening (credits|titles|sequence)|title sequence|main titles?)$/i,
  recap: /^(previously( on\b.*)?|recap)$/i,
  credits: /^(((end|ending|closing) )?credits|end titles)$/i,
};
/** intros and recaps start in the first quarter, credits in the second half */
const SKIP_BEFORE = 0.25;
const CREDITS_AFTER = 0.5;
/** shorter ones aren't worth a button (Up Next hides it 1 s before the end) */
const MIN_SKIP = 10;
/** longer ones aren't intros or recaps */
const MAX_SKIP = 5 * 60;
/** back-to-back chapters of the same kind are one part */
const JOIN_GAP = 1;

/** chapters as ffprobe (fluent-ffmpeg) lists them, in order */
export function toChapters(
  probed: Array<Record<string, unknown>> | undefined,
): Chapter[] {
  return (probed ?? [])
    .map((chapter) => ({
      start: roundTime(Number(chapter.start_time)),
      end: roundTime(Number(chapter.end_time)),
      title: String(
        (chapter.tags as Record<string, unknown>)?.title ??
          chapter['TAG:title'] ??
          '',
      ).trim(),
    }))
    .filter(
      (chapter) =>
        Number.isFinite(chapter.start) &&
        Number.isFinite(chapter.end) &&
        chapter.end > chapter.start,
    )
    .sort((a, b) => a.start - b.start);
}

/** files.chapters; null if not read yet (or unreadable) */
export function parseChapters(json: string | null): Chapter[] | null {
  if (!json) {
    return null;
  }
  try {
    const chapters = JSON.parse(json);
    return Array.isArray(chapters) ? chapters : null;
  } catch (e) {
    return null;
  }
}

/** the file's length (s): its duration, else where its last chapter ends */
export function getPlayLength(
  chapters: Chapter[] | null,
  duration: number | null,
): number {
  return duration > 0
    ? duration
    : Math.max(0, ...(chapters ?? []).map((chapter) => chapter.end));
}

/** files.chapter_roles; null if none set */
export function parseChapterRoles(json: string | null): ChapterRoles | null {
  if (!json) {
    return null;
  }
  try {
    return toChapterRoles(JSON.parse(json)) ?? null;
  } catch (e) {
    return null;
  }
}

/**
 * ChapterRoles from a request (or the db), keys in a fixed order; null if
 * none is set (`null`, `{}`, all empty); undefined if it isn't one.
 */
export function toChapterRoles(
  input: unknown,
): ChapterRoles | null | undefined {
  if (input === null || input === undefined) {
    return null;
  }
  if (typeof input !== 'object' || Array.isArray(input)) {
    return undefined;
  }
  const roles: ChapterRoles = {};
  for (const [key, value] of Object.entries(input)) {
    if (value === null || value === undefined || value === 0) {
      continue;
    }
    if (
      !KINDS.includes(key as MarkerKind) ||
      !Number.isInteger(value) ||
      Math.abs(value as number) > MAX_POSITION
    ) {
      return undefined;
    }
  }
  for (const kind of KINDS) {
    const position = (input as ChapterRoles)[kind];
    if (position) {
      roles[kind] = position;
    }
  }

  return Object.keys(roles).length ? roles : null;
}

/** the chapter at a position: 1 = the first, -1 = the last */
export function chapterAt(
  chapters: Chapter[],
  position: number,
): Chapter | undefined {
  return position > 0
    ? chapters[position - 1]
    : chapters[chapters.length + position];
}

/**
 * Intros, recaps and end credits: the chapters picked by hand (roles), the
 * other kinds by the chapters' names (see NAMES). Either way intros and
 * recaps must start in the first quarter and last 10 s–5 min, credits start
 * in the second half (a picked chapter that doesn't fit marks nothing: the
 * Nth chapter isn't the intro in every episode).
 */
export function getChapterMarkers(
  chapters: Chapter[] | null,
  duration: number | null,
  roles?: ChapterRoles | null,
): ChapterMarkers {
  const markers: ChapterMarkers = { skip: [], creditsAt: null };
  const length = getPlayLength(chapters, duration);
  if (!chapters?.length || !(length > 0)) {
    return markers;
  }

  const picked = new Map<Chapter, MarkerKind>();
  for (const kind of KINDS) {
    const chapter = roles?.[kind] ? chapterAt(chapters, roles[kind]) : null;
    if (chapter && !picked.has(chapter)) {
      picked.set(chapter, kind);
    }
  }
  const kindOf = (chapter: Chapter): MarkerKind | null => {
    if (picked.has(chapter)) {
      return picked.get(chapter);
    }
    const kind = kindByName(chapter.title);
    return kind && !roles?.[kind] ? kind : null;
  };

  for (const chapter of chapters) {
    const kind = kindOf(chapter);
    if (kind === 'credits') {
      if (
        markers.creditsAt === null &&
        chapter.start >= length * CREDITS_AFTER &&
        chapter.start < length
      ) {
        markers.creditsAt = chapter.start;
      }
      continue;
    }
    if (!kind || chapter.start >= length * SKIP_BEFORE) {
      continue;
    }
    const last = markers.skip[markers.skip.length - 1];
    if (last?.kind === kind && chapter.start - last.end <= JOIN_GAP) {
      last.end = chapter.end;
    } else {
      markers.skip.push({ kind, start: chapter.start, end: chapter.end });
    }
  }

  markers.skip = markers.skip.filter(
    (segment) =>
      segment.end - segment.start >= MIN_SKIP &&
      segment.end - segment.start <= MAX_SKIP,
  );
  return markers;
}

/** what a chapter's name says it is (after a "2. " numbering), see NAMES */
function kindByName(title: string): MarkerKind | null {
  const name = title.replace(/^\d+\s*[.):-]\s*/, '').trim();
  return NAMES.credits.test(name)
    ? 'credits'
    : NAMES.intro.test(name)
      ? 'intro'
      : NAMES.recap.test(name)
        ? 'recap'
        : null;
}

function roundTime(seconds: number): number {
  return Math.round(seconds * 1000) / 1000;
}
