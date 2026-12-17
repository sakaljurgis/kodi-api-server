import { Controller, Get, Head, Param, Req, Res } from '@nestjs/common';
import ApiResponse from '../Dto/api-response.dto';
import { AllFilesService } from './all-files.service';
import { Request, Response } from 'express';
import { TitleTypeEnum } from '../../Shared/Enum/title-type.enum';
import { KodiApiResponse } from '../Dto/kodi-api-response.type';
import NotificationResponse from '../Dto/notification-response.dto';
import { UpNextDto } from './up-next.dto';
import { SubtitlesDto } from './subtitles.dto';

@Controller('api/all')
export class AllFilesController {
  constructor(private readonly allFilesService: AllFilesService) {}

  @Get()
  getMenu(): ApiResponse {
    return this.allFilesService.getMenu();
  }

  @Get('show')
  getShows(): Promise<ApiResponse> {
    return this.allFilesService.getListOfTitles(TitleTypeEnum.show);
  }

  @Get('movie')
  async getMovies(): Promise<ApiResponse> {
    return this.allFilesService.getListOfTitles(TitleTypeEnum.movie);
  }

  @Get('scan')
  scanNewFiles(): KodiApiResponse {
    return this.allFilesService.scanNewFiles();
  }

  @Get('scan-all')
  scanAllFiles(): KodiApiResponse {
    return this.allFilesService.scanAllFiles();
  }

  @Get('delete/:fileId')
  async deleteFile(@Param('fileId') fileId: string): Promise<KodiApiResponse> {
    return this.allFilesService.deleteFile(fileId);
  }

  @Get('continue')
  getContinueWatching(): Promise<ApiResponse> {
    return this.allFilesService.getContinueWatching();
  }

  @Get('recent')
  getRecentlyAdded(): Promise<ApiResponse> {
    return this.allFilesService.getRecentlyAdded();
  }

  @Get('watched/:fileId')
  markWatched(@Param('fileId') fileId: string): Promise<KodiApiResponse> {
    return this.allFilesService.setWatched(fileId, true);
  }

  @Get('unwatched/:fileId')
  markUnwatched(@Param('fileId') fileId: string): Promise<KodiApiResponse> {
    return this.allFilesService.setWatched(fileId, false);
  }

  @Get('watched-title/:titleId{/:seasonId}{/:versionId}')
  markTitleWatched(
    @Param('titleId') titleId: string,
    @Param('seasonId') seasonId: string,
    @Param('versionId') versionId: string,
  ): Promise<KodiApiResponse> {
    return this.allFilesService.setTitleWatched(
      parseInt(titleId),
      parseInt(seasonId),
      parseInt(versionId),
      true,
    );
  }

  @Get('unwatched-title/:titleId{/:seasonId}{/:versionId}')
  markTitleUnwatched(
    @Param('titleId') titleId: string,
    @Param('seasonId') seasonId: string,
    @Param('versionId') versionId: string,
  ): Promise<KodiApiResponse> {
    return this.allFilesService.setTitleWatched(
      parseInt(titleId),
      parseInt(seasonId),
      parseInt(versionId),
      false,
    );
  }

  @Get('hide-file/:fileId')
  hideFromLibrary(@Param('fileId') fileId: string): Promise<KodiApiResponse> {
    return this.allFilesService.hideFromLibrary(fileId);
  }

  @Get('hide-version/:titleId/:seasonId/:versionId')
  hideVersionFromLibrary(
    @Param('titleId') titleId: string,
    @Param('seasonId') seasonId: string,
    @Param('versionId') versionId: string,
  ): Promise<KodiApiResponse> {
    return this.allFilesService.hideVersionFromLibrary(
      parseInt(titleId),
      parseInt(seasonId),
      parseInt(versionId),
    );
  }

  @Get('hide/:fileId')
  hideFromContinueWatching(
    @Param('fileId') fileId: string,
  ): Promise<KodiApiResponse> {
    return this.allFilesService.hideFromContinueWatching(fileId);
  }

  @Get('play/:fileId')
  @Head('play/:fileId')
  play(
    @Param('fileId') fileId: string,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    return this.allFilesService.play(fileId, request, response);
  }

  /** plain JSON for players' "Up next": the file and the episode after it */
  @Get('next/:fileId')
  getUpNext(@Param('fileId') fileId: string): Promise<UpNextDto> {
    return this.allFilesService.getUpNext(fileId);
  }

  /** plain JSON for players: the subtitle files to add to a file */
  @Get('subtitles/:fileId')
  getSubtitles(@Param('fileId') fileId: string): Promise<SubtitlesDto> {
    return this.allFilesService.getSubtitles(fileId);
  }

  /** a subtitle file (UTF-8); name: as in its url (Kodi reads it), only its extension matters here */
  @Get('subtitle/:id/:name')
  getSubtitle(
    @Param('id') id: string,
    @Param('name') name: string,
    @Res() response: Response,
  ): Promise<void> {
    return this.allFilesService.sendSubtitle(id, name, response);
  }

  /** versionId: any file of a version (release) of the season */
  @Get(':titleId{/:seasonId}{/:versionId}')
  getTitle(
    @Param('titleId') titleId: string, //actually a number, how to cast?
    @Param('seasonId') seasonId: string, //actually a number, how to cast?
    @Param('versionId') versionId: string,
  ): Promise<KodiApiResponse> {
    return this.allFilesService.loadTitle(
      parseInt(titleId),
      parseInt(seasonId),
      parseInt(versionId),
    );
  }
}
