import { makeFile, MEDIA_FOLDER } from '../../test/entities';
import { matchSubtitles } from './subtitle-match';

/** the video [subtitle] belongs to and the rule that found it */
function match(subtitle: string, videos: string[]) {
  const files = videos.map((path, i) => makeFile(i + 1, path));
  const [found] = matchSubtitles(
    [{ path: MEDIA_FOLDER + subtitle, relativePath: subtitle }],
    files,
  );
  return found && [videos[found.fileId - 1], found.match];
}

const episodes = [
  'Show.S01/Show.S01E01.720p.mkv',
  'Show.S01/Show.S01E02.720p.mkv',
];

describe('matchSubtitles', () => {
  it.each([
    ['name', 'Show.S01/Show.S01E02.720p.srt'],
    ['name', 'Show.S01/Show.S01E02.720p.English.SDH.srt'],
    ['name', 'Show.S01/show.s01e02.720P.en.srt'],
    ['subs-folder', 'Show.S01/Subs/Show.S01E02.720p.en.srt'],
    ['video-folder', 'Show.S01/Subs/Show.S01E02.720p/2_English.srt'],
    ['video-folder', 'Show.S01/Show.S01E02.720p/en.srt'],
    ['episode', 'Show.S01/Subtitles/Show.S01E02.1080p.OTHER.srt'],
    ['episode', 'Show.S01/Show 1x02.srt'],
  ])('%s: %s', (rule, subtitle) => {
    expect(match(subtitle, episodes)).toEqual([episodes[1], rule]);
  });

  it('movie: the only video of the release, its sample aside', () => {
    const videos = ['Movie.2019/movie-x264.mkv', 'Movie.2019/sample.mkv'];
    expect(match('Movie.2019/Subtitles/english.idx', videos)).toEqual([
      videos[0],
      'movie',
    ]);
  });

  it('none when there are several videos it could be for', () => {
    expect(match('Show.S01/Subs/english.srt', episodes)).toBeNull();
    expect(match('Show.S01/Show.S01E03.srt', episodes)).toBeNull();
  });

  it("none for another release's video", () => {
    expect(match('Other/Show.S01E02.srt', episodes)).toBeNull();
    expect(match('Show.S01E02.srt', episodes)).toBeNull();
  });

  it('the longest name wins', () => {
    const videos = ['M/Movie.mkv', 'M/Movie.Extended.mkv'];
    expect(match('M/Movie.Extended.en.srt', videos)).toEqual([
      videos[1],
      'name',
    ]);
    expect(match('M/Movie.en.srt', videos)).toEqual([videos[0], 'name']);
  });

  it("a name that only starts with the video's isn't its", () => {
    expect(match('M/Alien.srt', ['M/Alien.mkv', 'M/Other.mkv'])).not.toBeNull();
    expect(match('M/Aliens.srt', ['M/Alien.mkv', 'M/Other.mkv'])).toBeNull();
  });

  it('of the same episode twice in a release, the one in the nearest folder', () => {
    const videos = [
      'Show.S01/720p/Show.S01E02.720p.mkv',
      'Show.S01/1080p/Show.S01E02.1080p.mkv',
    ];
    expect(match('Show.S01/1080p/Subs/Show.S01E02.WEB.srt', videos)).toEqual([
      videos[1],
      'episode',
    ]);
  });
});
