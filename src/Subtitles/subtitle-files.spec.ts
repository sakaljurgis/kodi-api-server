import {
  getVobSubPath,
  isSubtitlePath,
  toSubtitleFiles,
} from './subtitle-files';

describe('toSubtitleFiles', () => {
  it('keeps text subtitles, and VobSub pairs as their .idx', () => {
    expect(
      toSubtitleFiles([
        '/m/a.srt',
        '/m/b.ASS',
        '/m/pair.idx',
        '/m/pair.SUB',
        '/m/alone.idx',
        '/m/microdvd.sub',
        '/m/video.mkv',
      ]),
    ).toEqual([
      { path: '/m/a.srt', format: 'srt' },
      { path: '/m/b.ASS', format: 'ass' },
      { path: '/m/pair.idx', format: 'vobsub' },
    ]);
  });

  it('a pair is in one folder', () => {
    expect(toSubtitleFiles(['/a/en.idx', '/b/en.sub'])).toEqual([]);
  });
});

it('isSubtitlePath goes by the extension, in any case', () => {
  expect(isSubtitlePath('/m/a.SRT')).toBe(true);
  expect(isSubtitlePath('/m/srt')).toBe(false);
  expect(isSubtitlePath('/m/a.srt.mkv')).toBe(false);
});

it('getVobSubPath finds the .sub as it is written on disk', () => {
  expect(getVobSubPath('/m/Movie.idx', ['other.sub', 'movie.SUB'])).toBe(
    'movie.SUB',
  );
  expect(getVobSubPath('/m/Movie.idx', [])).toBe('Movie.sub');
});
