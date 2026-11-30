import { Module } from '@nestjs/common';
import { AllFilesController } from './all-files.controller';
import { AllFilesService } from './all-files.service';
import { KodiApiResponseFactory } from '../kodi-api-response.factory';
import { StreamerModule } from '../../Streamer/streamer.module';
import { VideoFilesModule } from '../../VideoFiles/video-files.module';
import { WatchStateModule } from '../../WatchState/watch-state.module';
import { ArtworkModule } from '../../Artwork/artwork.module';
import { SubtitlesModule } from '../../Subtitles/subtitles.module';

@Module({
  imports: [
    StreamerModule,
    VideoFilesModule,
    WatchStateModule,
    ArtworkModule,
    SubtitlesModule,
  ],
  controllers: [AllFilesController],
  providers: [AllFilesService, KodiApiResponseFactory],
  exports: [AllFilesService],
})
export class AllFilesModule {}
