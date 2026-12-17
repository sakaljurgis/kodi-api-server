import {
  Chapter,
  ChapterRoles,
  getChapterMarkers,
  parseChapterRoles,
  toChapterRoles,
  toChapters,
} from './chapters';

/** chapters one after another: [title, length in s] */
function makeChapters(...parts: [string, number][]): Chapter[] {
  let start = 0;
  return parts.map(([title, length]) => {
    const chapter = { start, end: start + length, title };
    start += length;
    return chapter;
  });
}

const lengthOf = (chapters: Chapter[]) => chapters[chapters.length - 1].end;
const markers = (chapters: Chapter[], roles?: ChapterRoles) =>
  getChapterMarkers(chapters, lengthOf(chapters), roles);

describe('getChapterMarkers', () => {
  describe('by name', () => {
    it('finds the recap, intro and credits', () => {
      expect(
        markers(
          makeChapters(
            ['Previously On Some Show', 40],
            ['Intro', 60],
            ['Act 1', 1200],
            ['Act 2', 1200],
            ['End Credits', 90],
          ),
        ),
      ).toEqual({
        skip: [
          { kind: 'recap', start: 0, end: 40 },
          { kind: 'intro', start: 40, end: 100 },
        ],
        creditsAt: 2500,
      });
    });

    it.each(['Intro', 'opening credits', '2. Title Sequence', 'Main Titles'])(
      '"%s" is an intro',
      (name) => {
        const chapters = makeChapters([name, 60], ['Act 1', 2000]);
        expect(markers(chapters).skip).toEqual([
          { kind: 'intro', start: 0, end: 60 },
        ]);
      },
    );

    it.each([
      'The Crime Scene, Opening Credits',
      'Introduction',
      'Studio Logo',
      'Chapter 1',
      '00:00:00.000',
      '',
    ])('"%s" isn\'t', (name) => {
      const chapters = makeChapters([name, 60], ['Act 1', 2000]);
      expect(markers(chapters).skip).toEqual([]);
    });

    it('opening credits are no end credits', () => {
      const chapters = makeChapters(['Credits', 60], ['Act 1', 2000]);
      expect(markers(chapters).creditsAt).toBeNull();
    });

    it('an intro starts in the first quarter', () => {
      const chapters = makeChapters(
        ['Act 1', 600],
        ['Intro', 60],
        ['Act 2', 600],
      );
      expect(markers(chapters).skip).toEqual([]);
    });

    it.each([
      [9, 0],
      [10, 1],
      [300, 1],
      [301, 0],
    ])('an intro of %i s: %i', (length, count) => {
      const chapters = makeChapters(['Intro', length], ['Act 1', 3000]);
      expect(markers(chapters).skip).toHaveLength(count);
    });

    it('joins back-to-back ones', () => {
      const chapters = makeChapters(
        ['Opening Titles', 6],
        ['Main Title', 30],
        ['Act 1', 2000],
      );
      expect(markers(chapters).skip).toEqual([
        { kind: 'intro', start: 0, end: 36 },
      ]);
    });

    it('credits start at the first of several', () => {
      const chapters = makeChapters(
        ['Act 1', 2000],
        ['Credits', 60],
        ['End Credits', 60],
      );
      expect(markers(chapters).creditsAt).toBe(2000);
    });
  });

  describe('picked by hand', () => {
    const unnamed = makeChapters(
      ['Chapter 1', 30],
      ['Chapter 2', 60],
      ['Chapter 3', 2000],
      ['Chapter 4', 90],
    );

    it('by position, negative from the end', () => {
      expect(markers(unnamed, { recap: 1, intro: 2, credits: -1 })).toEqual({
        skip: [
          { kind: 'recap', start: 0, end: 30 },
          { kind: 'intro', start: 30, end: 90 },
        ],
        creditsAt: 2090,
      });
    });

    it("marks nothing where it doesn't fit", () => {
      // a 2000 s "intro", "credits" in the first half, no 9th chapter
      expect(markers(unnamed, { intro: 3 }).skip).toEqual([]);
      expect(markers(unnamed, { credits: 2 }).creditsAt).toBeNull();
      expect(markers(unnamed, { intro: 9 }).skip).toEqual([]);
    });

    it("wins over that kind's name, the other kinds are still named", () => {
      const named = makeChapters(
        ['Intro', 20],
        ['Cold Open', 60],
        ['Act 1', 2000],
        ['Credits', 90],
      );
      expect(markers(named, { intro: 2 })).toEqual({
        skip: [{ kind: 'intro', start: 20, end: 80 }],
        creditsAt: 2080,
      });
    });
  });

  it('marks nothing without chapters', () => {
    const none = { skip: [], creditsAt: null };
    expect(getChapterMarkers(null, 2700)).toEqual(none);
    expect(getChapterMarkers([], 2700)).toEqual(none);
  });

  it('without a duration takes where the last chapter ends', () => {
    const chapters = makeChapters(['Act 1', 2000], ['Credits', 90]);
    expect(getChapterMarkers(chapters, null).creditsAt).toBe(2000);
  });
});

describe('toChapters', () => {
  it('reads what ffprobe lists, in order, without empty ones', () => {
    expect(
      toChapters([
        { start_time: '60.0004', end_time: '90', 'TAG:title': ' Act 1 ' },
        { start_time: '0', end_time: '60.0004', tags: { title: 'Intro' } },
        { start_time: '90', end_time: '90', 'TAG:title': 'Empty' },
        { start_time: 'N/A', end_time: 'N/A' },
      ]),
    ).toEqual([
      { start: 0, end: 60, title: 'Intro' },
      { start: 60, end: 90, title: 'Act 1' },
    ]);
    expect(toChapters(undefined)).toEqual([]);
  });
});

describe('toChapterRoles', () => {
  it('keeps the set ones, null when none is', () => {
    expect(toChapterRoles({ credits: -1, intro: 2, recap: null })).toEqual({
      intro: 2,
      credits: -1,
    });
    expect(toChapterRoles(null)).toBeNull();
    expect(toChapterRoles({})).toBeNull();
    expect(toChapterRoles({ intro: 0 })).toBeNull();
  });

  it.each([
    [{ outro: 1 }],
    [{ intro: 1.5 }],
    [{ intro: '2' }],
    [{ intro: 100 }],
    [[1]],
    ['intro'],
  ])('%j is refused', (input) => {
    expect(toChapterRoles(input)).toBeUndefined();
  });

  it('what is broken in the db is none', () => {
    expect(parseChapterRoles('{"intro":')).toBeNull();
    expect(parseChapterRoles('{"outro":1}')).toBeNull();
    expect(parseChapterRoles('{"intro":1}')).toEqual({ intro: 1 });
  });
});
