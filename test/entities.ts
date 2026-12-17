import { ArtworkEntity } from '../src/Shared/Entity/artwork.entity';
import { FileEntity } from '../src/Shared/Entity/file.entity';
import { TitleEntity } from '../src/Shared/Entity/title.entity';
import { WatchStateEntity } from '../src/Shared/Entity/watch-state.entity';
import { StreamProviderEnum } from '../src/Shared/Enum/stream-provider.enum';
import { TitleTypeEnum } from '../src/Shared/Enum/title-type.enum';
import { parseRelativePath } from '../src/VideoFiles/Update/TitleParser/title-parser';

/** where the made-up files are */
export const MEDIA_FOLDER = '/media/videos/';

/** a file as a scan adds it: name, season and info parsed from its path */
export function makeFile(
  id: number,
  relativePath: string,
  fields: Partial<FileEntity> = {},
): FileEntity {
  const { info, infos } = parseRelativePath(relativePath);

  return Object.assign(new FileEntity(), {
    id,
    path: MEDIA_FOLDER + relativePath,
    relativePath,
    fileName: relativePath.split('/').pop(),
    info: JSON.stringify(info),
    infos: JSON.stringify(infos),
    season: info.season ?? null,
    size: 1000,
    duration: 2700,
    deleted: false,
    hidden: false,
    addedAt: null,
    streamProvider: StreamProviderEnum.fs,
    ...fields,
  });
}

export function makeTitle(
  id: number,
  title: string,
  type: TitleTypeEnum = TitleTypeEnum.show,
): TitleEntity {
  return Object.assign(new TitleEntity(), { id, title, type });
}

/** the files get the title */
export function addFiles(title: TitleEntity, files: FileEntity[]) {
  for (const file of files) {
    file.title = title;
    file.titleId = title.id;
  }

  return files;
}

/** a TMDB match; without tmdbTitle: looked up, nothing found */
export function makeArtwork(
  key: string,
  fields: Partial<ArtworkEntity> = {},
): ArtworkEntity {
  const [type, query, year] = key.split('|');

  return Object.assign(new ArtworkEntity(), {
    key,
    type,
    query,
    year: year ? Number(year) : null,
    tmdbId: null,
    tmdbTitle: null,
    tmdbYear: null,
    manual: false,
    ...fields,
  });
}

export function makeState(
  fileId: number,
  fields: Partial<WatchStateEntity> = {},
): WatchStateEntity {
  return Object.assign(new WatchStateEntity(), {
    fileId,
    position: 0,
    duration: null,
    watched: false,
    playCount: 0,
    lastPlayed: null,
    finishedAt: null,
    updatedAt: 0,
    client: null,
    hidden: false,
    ...fields,
  });
}

export const names = (files: { fileName: string }[]) =>
  files.map((file) => file.fileName);
