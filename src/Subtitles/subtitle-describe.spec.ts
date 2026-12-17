import {
  describeSubtitles,
  readSubtitleName,
  SubtitleToDescribe,
} from './subtitle-describe';

const VIDEO = '/m/Show.S01/Show.S01E01.It.Begins.720p.mkv';
const STEM = VIDEO.replace('.mkv', '');

describe('readSubtitleName', () => {
  it.each([
    [STEM + '.srt', null, false, false],
    [STEM + '.en.srt', 'en', false, false],
    [STEM + '.English.SDH.srt', 'en', false, true],
    [STEM + '.lit.forced.srt', 'lt', true, false],
    [STEM + '.Lietuvių.srt', 'lt', false, false],
    ['/m/Show.S01/Subs/2_English.srt', 'en', false, false],
    ['/m/Show.S01/english.idx', 'en', false, false],
    // hearing impaired, not Hindi
    [STEM + '.en.hi.srt', 'en', false, true],
    // a word of the title isn't a language
    ['/m/Show.S01/Subs/Show.S01E01.It.Begins.1080p.srt', null, false, false],
  ])('%s', (path, language, forced, sdh) => {
    expect(readSubtitleName(path, VIDEO)).toEqual({ language, forced, sdh });
  });
});

describe('describeSubtitles', () => {
  /** a subtitle of a 45 min video, 500 cues */
  const makeSubtitle = (
    id: number,
    name: string,
    fields: Partial<SubtitleToDescribe> = {},
  ): SubtitleToDescribe => ({
    id,
    path: STEM + name,
    format: 'srt',
    hash: 'hash ' + id,
    cues: 500,
    soundCues: 0,
    textLanguage: null,
    videoPath: VIDEO,
    videoDuration: 2700,
    ...fields,
  });
  const labels = (...subtitles: SubtitleToDescribe[]) =>
    describeSubtitles(subtitles).map(({ id, label }) => [id, label]);

  it('takes the language from the name, else from the text', () => {
    expect(
      labels(
        makeSubtitle(1, '.en.srt', { textLanguage: 'lt' }),
        makeSubtitle(2, '.srt', { textLanguage: 'lt' }),
        makeSubtitle(3, '.srt'),
      ),
    ).toEqual([
      [1, 'English'],
      [2, 'Lithuanian'],
      [3, 'Unknown'],
    ]);
  });

  it('offers the same bytes once', () => {
    expect(
      labels(
        makeSubtitle(1, '.en.srt', { hash: 'same' }),
        makeSubtitle(2, '.english.srt', { hash: 'same' }),
      ),
    ).toEqual([[1, 'English']]);
  });

  describe('forced', () => {
    it('is one with less than 2 cues a minute', () => {
      expect(labels(makeSubtitle(1, '.en.srt', { cues: 89 }))).toEqual([
        [1, 'English (forced)'],
      ]);
      expect(labels(makeSubtitle(1, '.en.srt', { cues: 90 }))).toEqual([
        [1, 'English'],
      ]);
    });

    it("isn't guessed for a VobSub (its cues aren't read)", () => {
      expect(
        labels(makeSubtitle(1, '.en.idx', { format: 'vobsub', cues: null })),
      ).toEqual([[1, 'English']]);
    });
  });

  describe('SDH', () => {
    it('is the one with clearly more sounds than another of its language', () => {
      expect(
        labels(
          makeSubtitle(1, '.1.en.srt', { soundCues: 60 }),
          makeSubtitle(2, '.2.en.srt', { soundCues: 2 }),
        ),
      ).toEqual([
        [2, 'English'],
        [1, 'English SDH'],
      ]);
    });

    it("isn't guessed for one alone, or against another language", () => {
      expect(
        labels(
          makeSubtitle(1, '.en.srt', { soundCues: 60 }),
          makeSubtitle(2, '.lt.srt', { soundCues: 0 }),
        ),
      ).toEqual([
        [1, 'English'],
        [2, 'Lithuanian'],
      ]);
    });

    it("isn't a small difference", () => {
      expect(
        labels(
          makeSubtitle(1, '.1.en.srt', { soundCues: 20 }),
          makeSubtitle(2, '.2.en.srt', { soundCues: 15 }),
        ),
      ).toEqual([
        [1, 'English'],
        [2, 'English'],
      ]);
    });
  });

  describe("other releases' subtitles", () => {
    const otherRelease = '1080p · BluRay · LT EN — GRP';

    it('only in languages the video has none of its own in, last', () => {
      expect(
        labels(
          makeSubtitle(1, '.lt.srt', { otherRelease }),
          makeSubtitle(2, '.en.srt', { otherRelease }),
          makeSubtitle(3, '.en.srt'),
        ),
      ).toEqual([
        [3, 'English'],
        [1, `Lithuanian · from ${otherRelease}`],
      ]);
    });

    it("the url's name has no language tags of the release", () => {
      const [{ fileName }] = describeSubtitles([
        makeSubtitle(1, '.ru.srt', { otherRelease }),
      ]);
      expect(fileName).toBe('from.1080p.BluRay.ru.srt');
    });
  });

  it('names the url so that Kodi reads language and flags from it', () => {
    const fileNames = describeSubtitles([
      makeSubtitle(1, '.en.srt'),
      makeSubtitle(2, '.en.sdh.srt'),
      makeSubtitle(3, '.en.forced.ass', { format: 'ass' }),
      makeSubtitle(4, '.lt.idx', { format: 'vobsub', cues: null }),
      makeSubtitle(5, '.srt'),
    ]).map(({ fileName }) => fileName);
    expect(fileNames).toEqual([
      'en.srt',
      'SDH.en.srt',
      'en.forced.ass',
      'lt.idx',
      'subtitle.srt',
    ]);
  });
});
