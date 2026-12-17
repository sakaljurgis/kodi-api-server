import { makeFile, names } from '../../../test/entities';
import { getReleaseLabel, splitVersions } from './file-versions';

const makeFiles = (paths: string[]) =>
  paths.map((path, i) => makeFile(i + 1, path));

describe('splitVersions', () => {
  it('is null when no episode is there twice', () => {
    expect(
      splitVersions(makeFiles(['A/S.S01E01.mkv', 'B/S.S01E02.mkv'])),
    ).toBeNull();
  });

  it('is null when everything is in one release', () => {
    expect(
      splitVersions(
        makeFiles(['A/S.S01E01.mkv', 'A/S.S01E01.mp4', 'A/S.S01E02.mkv']),
      ),
    ).toBeNull();
  });

  it('makes each release with several episodes a version, in order', () => {
    const { versions, others } = splitVersions(
      makeFiles([
        'S.S01.1080p.WEB-DL.x264-AAA/S.S01E02.mkv',
        'S.S01.2160p.WEB-DL.x265-BBB/S.S01E01.mkv',
        'S.S01.1080p.WEB-DL.x264-AAA/S.S01E01.mkv',
        'S.S01.2160p.WEB-DL.x265-BBB/S.S01E02.mkv',
      ]),
    );
    expect(others).toEqual([]);
    expect(
      versions.map(({ id, label, files }) => [id, label, names(files)]),
    ).toEqual([
      [1, '1080p · WEB-DL · x264 — AAA', ['S.S01E01.mkv', 'S.S01E02.mkv']],
      [2, '2160p · WEB-DL · x265 — BBB', ['S.S01E01.mkv', 'S.S01E02.mkv']],
    ]);
  });

  it('leaves loose files and single episodes as files', () => {
    const { versions, others } = splitVersions(
      makeFiles([
        'S.S01.1080p.WEB.x264-AAA/S.S01E01.mkv',
        'S.S01.1080p.WEB.x264-AAA/S.S01E02.mkv',
        'S.S01E02.2160p.mkv',
        'S.S01E01.2160p-CCC/S.S01E01.2160p.mkv',
      ]),
    );
    expect(versions).toHaveLength(1);
    expect(names(others)).toEqual(['S.S01E01.2160p.mkv', 'S.S01E02.2160p.mkv']);
  });

  // only the first one is: the others' labels are compared with its new one
  it.failing('calls releases that look the same by their folders', () => {
    const { versions } = splitVersions(
      makeFiles([
        'Show S01 1080p/S.S01E01.mkv',
        'Show S01 1080p/S.S01E02.mkv',
        'Show Season 1 1080p/S.S01E01.mkv',
        'Show Season 1 1080p/S.S01E02.mkv',
      ]),
    );
    expect(versions.map((version) => version.label)).toEqual([
      'Show S01 1080p',
      'Show Season 1 1080p',
    ]);
  });
});

describe('getReleaseLabel', () => {
  it.each([
    [
      'Show.S01.1080p.BDRip.HEVC.LT.EN-GRP',
      '1080p · BDRip · HEVC · LT EN — GRP',
    ],
    [
      'Show.S01.2160p.WEB-DL.HDR10+.H.265-GRP',
      '2160p · WEB-DL · H.265 · HDR10+ — GRP',
    ],
    [
      'Show (2009) S01 (1080p BluRay x265 Silence)',
      '1080p · BluRay · x265 — Silence',
    ],
    ['Show.S01.4K.Blu-Ray.DoVi', '2160p · BluRay · DV'],
    ['Show.S01.720p.LT.EN.ENSubs', '720p · LT EN · EN subs'],
    // "en", "lt" in lower case are words
    ['show.en.vacances.s01.720p', '720p'],
    // the last tag isn't a group
    ['Show.S01.WEB-DL.1080p', '1080p · WEB-DL'],
    ['Show Season 1', 'Show Season 1'],
  ])('%s → %s', (folder, label) => {
    expect(getReleaseLabel(folder)).toBe(label);
  });

  // "1080p · WEB-DL — DL"
  it.failing("the DL of a WEB-DL at the end isn't a group", () => {
    expect(getReleaseLabel('Show.S01.1080p.WEB-DL')).toBe('1080p · WEB-DL');
  });

  it("takes what the folder doesn't say from the file name", () => {
    expect(getReleaseLabel('Show S01', 'Show.S01E01.1080p.x264-GRP.mkv')).toBe(
      '1080p · x264 — GRP',
    );
  });
});
