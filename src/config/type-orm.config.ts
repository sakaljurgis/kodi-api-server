import { LrtCategory } from '../KodiApi/LRT/LrtApiClient/Entity/lrt-category.entity';
import { ConfigService } from './config.service';
import { EntityClassOrSchema } from '@nestjs/typeorm/dist/interfaces/entity-class-or-schema.type';
import { TitleEntity } from '../Shared/Entity/title.entity';
import { FileEntity } from '../Shared/Entity/file.entity';
import { TorrentEntity } from '../Shared/Entity/torrent.entity';
import { WatchStateEntity } from '../Shared/Entity/watch-state.entity';
import { ArtworkEntity } from '../Shared/Entity/artwork.entity';
import { SubtitleEntity } from '../Shared/Entity/subtitle.entity';
import { join } from 'path';

export class TypeOrmConfig {
  constructor(configService: ConfigService) {
    this.type = 'sqlite';
    this.database = join(
      configService.getPaths().getDbFolderPath(),
      configService.getEnv('DB_FILENAME'),
    );
    this.entities = [
      LrtCategory,
      TitleEntity,
      FileEntity,
      TorrentEntity,
      WatchStateEntity,
      ArtworkEntity,
      SubtitleEntity,
    ];
  }
  type: 'sqlite';
  database: string;
  entities: Array<EntityClassOrSchema>;
}
