import { NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { createDatabase } from '../../test/database';
import { addFiles, makeFile, makeState, makeTitle } from '../../test/entities';
import { FileEntity } from '../Shared/Entity/file.entity';
import { TitleEntity } from '../Shared/Entity/title.entity';
import { WatchStateEntity } from '../Shared/Entity/watch-state.entity';
import { TitleTypeEnum } from '../Shared/Enum/title-type.enum';
import { PlaybackEvent, PlaybackReport } from './Dto/playback-report.dto';
import { WatchStateService } from './watch-state.service';

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const NOW = Date.UTC(2026, 5, 15, 20);
const DURATION = 2700;

describe('WatchStateService', () => {
  let database: DataSource;
  let service: WatchStateService;

  beforeEach(async () => {
    // only the date: the db needs the real timers
    jest.useFakeTimers({
      now: NOW,
      doNotFake: [
        'hrtime',
        'nextTick',
        'performance',
        'queueMicrotask',
        'setImmediate',
        'clearImmediate',
        'setInterval',
        'clearInterval',
        'setTimeout',
        'clearTimeout',
      ],
    });
    database = await createDatabase();
    service = new WatchStateService(
      database.getRepository(WatchStateEntity),
      database.getRepository(FileEntity),
    );
  });

  afterEach(async () => {
    jest.useRealTimers();
    await database.destroy();
  });

  /** a title with files, ids from [titleId] * 100 + 1 on */
  async function addTitle(
    titleId: number,
    type: TitleTypeEnum,
    paths: string[],
    fields: Partial<FileEntity> = {},
  ): Promise<void> {
    const title = makeTitle(titleId, 'Title ' + titleId, type);
    await database.getRepository(TitleEntity).insert(title);
    const files = paths.map((path, i) =>
      makeFile(titleId * 100 + i + 1, path, { duration: DURATION, ...fields }),
    );
    await database.getRepository(FileEntity).save(addFiles(title, files));
  }
  const addShow = (titleId: number, paths: string[]) =>
    addTitle(titleId, TitleTypeEnum.show, paths);
  const addMovie = (titleId: number, paths: string[]) =>
    addTitle(titleId, TitleTypeEnum.movie, paths);

  const report = (
    fileId: number,
    position: number,
    event: PlaybackEvent = 'tick',
    at: number | null = null,
  ) =>
    service.report(
      fileId,
      new PlaybackReport(position, DURATION, event, 'test', at),
    );
  /** played to the end, [later] than now (ms) */
  const finish = async (fileId: number, later = 0) => {
    jest.setSystemTime(Date.now() + later);
    await report(fileId, DURATION / 2);
    await report(fileId, DURATION, 'end');
  };
  /** each watched once, one after another, [daysAgo] */
  const addWatched = (fileIds: number[], daysAgo: number) =>
    database.getRepository(WatchStateEntity).save(
      fileIds.map((fileId, i) => {
        const at = NOW - daysAgo * DAY + i * MINUTE;
        return makeState(fileId, {
          watched: true,
          playCount: 1,
          lastPlayed: at,
          finishedAt: at,
          updatedAt: at,
        });
      }),
    );
  const continueWatching = async () =>
    (await service.getContinueWatching(await service.getAll())).map(
      (file) => file.id,
    );

  describe('report', () => {
    beforeEach(() => addMovie(1, ['Movie.2019.mkv']));

    it('keeps where it stopped', async () => {
      await report(101, 600, 'stop');
      expect(await service.get(101)).toMatchObject({
        position: 600,
        duration: DURATION,
        watched: false,
        playCount: 0,
        lastPlayed: NOW,
        client: 'test',
      });
    });

    it('the first 10 s leave the resume point where it was', async () => {
      await report(101, 600);
      await report(101, 9);
      expect((await service.get(101)).position).toBe(600);
      await report(101, 10);
      expect((await service.get(101)).position).toBe(10);
    });

    it('from 90% on it is watched, once per play-through', async () => {
      await report(101, DURATION * 0.9 - 1);
      expect((await service.get(101)).watched).toBe(false);

      await report(101, DURATION * 0.9);
      await report(101, DURATION * 0.95);
      await report(101, DURATION, 'end');
      expect(await service.get(101)).toMatchObject({
        watched: true,
        position: 0,
        playCount: 1,
        finishedAt: NOW,
      });

      await report(101, 600);
      await report(101, DURATION, 'end');
      expect((await service.get(101)).playCount).toBe(2);
    });

    it('sent late is ignored when something newer is in', async () => {
      await report(101, 600);
      await report(101, 100, 'tick', NOW - MINUTE);
      expect((await service.get(101)).position).toBe(600);
    });

    it('is never in the future', async () => {
      await report(101, 600, 'tick', NOW + DAY);
      expect((await service.get(101)).lastPlayed).toBe(NOW);
    });

    it("of a file that isn't there", async () => {
      await expect(report(999, 600)).rejects.toThrow(NotFoundException);
    });
  });

  it('setWatched: watched counts as played, unwatched as never', async () => {
    await addShow(1, ['S.S01E01.mkv', 'S.S01E02.mkv']);
    await report(101, 600);
    await service.setWatched([101, 102], true);
    expect(await service.get(101)).toMatchObject({
      watched: true,
      playCount: 1,
      position: 0,
      lastPlayed: NOW,
    });
    await service.setWatched([101], false);
    expect(await service.get(101)).toMatchObject({
      watched: false,
      playCount: 0,
      lastPlayed: null,
      finishedAt: null,
    });
    expect((await service.get(102)).watched).toBe(true);
  });

  it('countWatched: an episode once, in any release, no samples', () => {
    const files = [
      makeFile(1, 'A/S.S01E01.mkv'),
      makeFile(2, 'B/S.S01E01.mkv'),
      makeFile(3, 'A/S.S01E02.mkv'),
      makeFile(4, 'A/S.S01E03.sample.mkv'),
    ];
    const states = new Map([[2, makeState(2, { watched: true })]]);
    expect(service.countWatched(files, states)).toEqual({
      watched: 1,
      total: 2,
    });
  });

  describe('getContinueWatching', () => {
    it('a movie until it is finished', async () => {
      await addMovie(1, ['Movie.2019.mkv']);
      expect(await continueWatching()).toEqual([]);
      await report(101, 600);
      expect(await continueWatching()).toEqual([101]);
      await finish(101);
      expect(await continueWatching()).toEqual([]);
    });

    it('a show goes on to the next episode, until the last one', async () => {
      await addShow(1, ['S.S01E01.mkv', 'S.S01E02.mkv', 'S.S02E01.mkv']);
      await report(101, 600);
      expect(await continueWatching()).toEqual([101]);
      await finish(101);
      expect(await continueWatching()).toEqual([102]);
      await finish(102, MINUTE);
      expect(await continueWatching()).toEqual([103]);
      await finish(103, MINUTE);
      expect(await continueWatching()).toEqual([]);
    });

    it('latest activity first', async () => {
      await addMovie(1, ['A.2001.mkv']);
      await addMovie(2, ['B.2002.mkv']);
      await report(101, 600, 'stop', NOW - DAY);
      await report(201, 600, 'stop', NOW - MINUTE);
      expect(await continueWatching()).toEqual([201, 101]);
      await report(101, 700);
      expect(await continueWatching()).toEqual([101, 201]);
    });

    it('only what was played in the last 3 months', async () => {
      await addMovie(1, ['A.2001.mkv']);
      await addMovie(2, ['B.2002.mkv']);
      await report(101, 600, 'stop', Date.UTC(2026, 2, 14));
      await report(201, 600, 'stop', Date.UTC(2026, 2, 16));
      expect(await continueWatching()).toEqual([201]);
    });

    it('not a hidden one, until it is played again', async () => {
      await addMovie(1, ['A.2001.mkv']);
      await report(101, 600);
      await service.hide(101);
      expect(await continueWatching()).toEqual([]);
      await report(101, 700);
      expect(await continueWatching()).toEqual([101]);
    });

    it('not files hidden from the library or deleted', async () => {
      await addTitle(1, TitleTypeEnum.movie, ['A.mkv'], { hidden: true });
      await addTitle(2, TitleTypeEnum.movie, ['B.mkv'], { deleted: true });
      await report(101, 600);
      await report(201, 600);
      expect(await continueWatching()).toEqual([]);
    });

    it('never from an episode into the specials', async () => {
      await addShow(1, ['S.S01E01.mkv', 'S.S00E01.mkv']);
      await finish(101);
      expect(await continueWatching()).toEqual([]);
    });

    it('stays in the release', async () => {
      await addShow(1, [
        'A/S.S01E01.mkv',
        'A/S.S01E02.mkv',
        'B/S.S01E01.mkv',
        'B/S.S01E02.mkv',
      ]);
      await finish(103);
      expect(await continueWatching()).toEqual([104]);
    });

    it('watching out of order goes on to the next unwatched one', async () => {
      await addShow(1, ['S.S01E01.mkv', 'S.S01E02.mkv', 'S.S01E03.mkv']);
      await finish(102);
      await finish(101, MINUTE);
      expect(await continueWatching()).toEqual([103]);
    });

    describe('a rewatch', () => {
      const season = [1, 2, 3, 4].map((episode) => `S.S01E0${episode}.mkv`);

      it('goes on to the next episode, though all were watched', async () => {
        await addShow(1, season);
        await addWatched([101, 102, 103, 104], 400);
        await finish(101);
        expect(await continueWatching()).toEqual([102]);
        await finish(102, DAY);
        expect(await continueWatching()).toEqual([103]);
      });

      it("of one episode doesn't go back over this week's", async () => {
        await addShow(1, season);
        await addWatched([101, 102, 103], 1);
        await finish(102);
        expect(await continueWatching()).toEqual([104]);
      });

      it('a week or more later is a new run', async () => {
        await addShow(1, season);
        await addWatched([101, 102, 103], 8);
        await finish(102);
        expect(await continueWatching()).toEqual([103]);
      });

      it('stopped in the first seconds is still there', async () => {
        await addShow(1, season);
        await addWatched([101, 102, 103, 104], 400);
        await report(103, 2, 'stop');
        expect(await continueWatching()).toEqual([103]);
      });

      it('of a movie, opened for a moment, is there too', async () => {
        await addMovie(1, ['Movie.2019.mkv']);
        await addWatched([101], 30);
        expect(await continueWatching()).toEqual([]);
        await report(101, 3, 'stop');
        expect(await continueWatching()).toEqual([101]);
      });
    });
  });
});
