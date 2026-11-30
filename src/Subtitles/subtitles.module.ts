import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SubtitleEntity } from '../Shared/Entity/subtitle.entity';
import { FileEntity } from '../Shared/Entity/file.entity';
import { SubtitlesService } from './subtitles.service';

/** subtitle files next to the videos (found by scans) */
@Module({
  imports: [TypeOrmModule.forFeature([SubtitleEntity, FileEntity])],
  providers: [SubtitlesService],
  exports: [SubtitlesService],
})
export class SubtitlesModule {}
