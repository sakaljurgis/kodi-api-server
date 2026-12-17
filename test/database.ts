import { join } from 'path';
import { DataSource } from 'typeorm';
import { LrtCategory } from '../src/KodiApi/LRT/LrtApiClient/Entity/lrt-category.entity';
import { ArtworkEntity } from '../src/Shared/Entity/artwork.entity';
import { FileEntity } from '../src/Shared/Entity/file.entity';
import { SubtitleEntity } from '../src/Shared/Entity/subtitle.entity';
import { TitleEntity } from '../src/Shared/Entity/title.entity';
import { TorrentEntity } from '../src/Shared/Entity/torrent.entity';
import { WatchStateEntity } from '../src/Shared/Entity/watch-state.entity';

/** an empty db (in memory, or a file), its schema made by the migrations as on the server */
export function createDatabase(database = ':memory:'): Promise<DataSource> {
  return new DataSource({
    type: 'sqlite',
    database,
    entities: [
      LrtCategory,
      TitleEntity,
      FileEntity,
      TorrentEntity,
      WatchStateEntity,
      ArtworkEntity,
      SubtitleEntity,
    ],
    migrations: [join(__dirname, '../migrations/*.ts')],
    migrationsRun: true,
  }).initialize();
}
