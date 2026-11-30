import { FileEntity } from '../../Shared/Entity/file.entity';
import { TitleEntity } from '../../Shared/Entity/title.entity';
import { TitleTypeEnum } from '../../Shared/Enum/title-type.enum';
import { getEpisodeKey, isSample } from '../../Shared/Util/file-order';
import { getMovieQuery } from '../../Artwork/artwork-query';

/** files of a title found further apart than this were added separately */
const BATCH_GAP_MS = 12 * 60 * 60 * 1000;
/** the same for files found before added_at was kept: by how far apart their ids are */
const BATCH_GAP_IDS = 50;

export interface RecentAddition {
  title: TitleEntity;
  /** the title's live files, samples left out */
  titleFiles: FileEntity[];
  /** what was added last (files found together) */
  added: FileEntity[];
  /** the title had nothing before */
  isNewTitle: boolean;
  /** shows: the seasons of what was added, in order */
  seasons: number[];
  /** shows: seasons that had no files before */
  newSeasons: number[];
  /** shows: episodes that weren't there in another release before */
  newEpisodes: number;
  /** when it was added, if known */
  addedAt: number | null;
}

/**
 * One entry per title, newest first: what was added to it last. File ids
 * follow the order files were found, so they order the titles; files of a
 * title found within a few hours of each other (or, without dates, with ids
 * close together) were added together. Additions already watched are left
 * out (see isWatchedAddition), so older ones fill the list.
 */
export function getRecentAdditions(
  liveFiles: FileEntity[],
  limit: number,
  isWatched: (fileEntity: FileEntity) => boolean = () => false,
): RecentAddition[] {
  const byTitle = new Map<number, FileEntity[]>();
  const titles = new Map<number, TitleEntity>();
  const newestFirst = liveFiles
    .filter((fileEntity) => fileEntity.title && !isSample(fileEntity))
    .sort((a, b) => b.id - a.id);
  for (const fileEntity of newestFirst) {
    byTitle.set(fileEntity.titleId, [
      ...(byTitle.get(fileEntity.titleId) ?? []),
      fileEntity,
    ]);
    titles.set(fileEntity.titleId, fileEntity.title);
  }

  const additions: RecentAddition[] = [];
  for (const [titleId, titleFiles] of byTitle) {
    if (additions.length >= limit) {
      break;
    }

    let count = 1;
    while (
      count < titleFiles.length &&
      addedTogether(titleFiles[count - 1], titleFiles[count])
    ) {
      count++;
    }
    const added = titleFiles.slice(0, count);
    const before = titleFiles.slice(count);
    const title = titles.get(titleId);

    const seasons = [];
    const newSeasons = [];
    let newEpisodes = 0;
    if (title.type === TitleTypeEnum.show) {
      seasons.push(...new Set(added.map((fileEntity) => fileEntity.season)));
      seasons.sort((a, b) => a - b);
      newSeasons.push(
        ...seasons.filter(
          (season) =>
            !before.some((fileEntity) => fileEntity.season === season),
        ),
      );
      const episodesBefore = new Set(before.map(getEpisodeKey));
      newEpisodes = new Set(
        added
          .map(getEpisodeKey)
          .filter((episode) => !episodesBefore.has(episode)),
      ).size;
    }

    const addition: RecentAddition = {
      title,
      titleFiles,
      added,
      isNewTitle: before.length === 0,
      seasons,
      newSeasons,
      newEpisodes,
      addedAt: added[0].addedAt ?? null,
    };
    if (!isWatchedAddition(addition, isWatched)) {
      additions.push(addition);
    }
  }

  return additions;
}

/**
 * Movies: every film added was watched, in any of the title's files (a new
 * release of a film already seen counts as watched; a franchise title's other
 * films don't matter). Shows: every season added was watched to the end, all
 * of its episodes, not only the added ones (any release of an episode counts;
 * specials only when nothing else was added).
 */
export function isWatchedAddition(
  addition: RecentAddition,
  isWatched: (fileEntity: FileEntity) => boolean,
): boolean {
  const { title, titleFiles, added, seasons } = addition;
  if (title.type === TitleTypeEnum.movie) {
    const getFilm = (fileEntity: FileEntity) =>
      getMovieQuery(fileEntity, title).key;
    const films = new Set(added.map(getFilm));

    return allWatched(
      titleFiles.filter((fileEntity) => films.has(getFilm(fileEntity))),
      getFilm,
      isWatched,
    );
  }

  const regularSeasons = seasons.filter((season) => season !== 0);
  const checked = new Set(regularSeasons.length ? regularSeasons : seasons);

  return allWatched(
    titleFiles.filter((fileEntity) => checked.has(fileEntity.season)),
    getEpisodeKey,
    isWatched,
  );
}

/** each group of [files] (by [getKey]) has a watched file */
function allWatched(
  files: FileEntity[],
  getKey: (fileEntity: FileEntity) => string,
  isWatched: (fileEntity: FileEntity) => boolean,
): boolean {
  const groups = new Map<string, boolean>();
  for (const fileEntity of files) {
    const key = getKey(fileEntity);
    groups.set(key, groups.get(key) || isWatched(fileEntity));
  }

  return groups.size > 0 && [...groups.values()].every(Boolean);
}

/** [newer] and [older] are files of the same title, by id */
function addedTogether(newer: FileEntity, older: FileEntity): boolean {
  if (newer.addedAt && older.addedAt) {
    return newer.addedAt - older.addedAt <= BATCH_GAP_MS;
  }
  if (newer.addedAt || older.addedAt) {
    return false;
  }

  return newer.id - older.id <= BATCH_GAP_IDS;
}
