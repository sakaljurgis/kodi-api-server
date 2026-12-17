import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  ParseIntPipe,
  Post,
  Redirect,
  Res,
} from '@nestjs/common';
import { Response } from 'express';
import { createReadStream } from 'fs';
import { join } from 'path';
import { LibraryService } from './library.service';
import { TitleRule } from '../VideoFiles/TitleRules/title-rule';

@Controller('library')
export class LibraryController {
  constructor(private readonly libraryService: LibraryService) {}

  @Get()
  @Header('content-type', 'text/html')
  main(@Res() res: Response) {
    createReadStream(join(__dirname, './View/index.html')).pipe(res);
  }

  @Get('data')
  getData() {
    return this.libraryService.getData();
  }

  /** saving or deleting a rule re-parses the titles right away */
  @Post('rules')
  saveRule(@Body() rule: Partial<TitleRule>) {
    return this.libraryService.saveRule(rule ?? {});
  }

  @Delete('rules/:id')
  deleteRule(@Param('id') id: string) {
    return this.libraryService.deleteRule(id);
  }

  @Post('hidden')
  setHidden(@Body() body: { fileIds: number[]; hidden: boolean }) {
    return this.libraryService.setHidden(body?.fileIds, body?.hidden);
  }

  /** `{id, fine}`: "It's fine" on one of a suspicious title's checks, or undone */
  @Post('checks')
  setCheckFine(@Body() body: { id: string; fine: boolean }) {
    return this.libraryService.setCheckFine(body?.id, body?.fine);
  }

  @Post('reparse')
  reparse() {
    return this.libraryService.reparse();
  }

  /** {running, left, read, failed}: left = files never read when not running */
  @Get('chapters')
  getChapterReading() {
    return this.libraryService.getChapterReading();
  }

  /** starts reading the chapters of files never read (background, minutes) */
  @Post('chapters')
  readChapters() {
    return this.libraryService.readChapters();
  }

  /**
   * `{fileIds, roles}` → each file's chapters and the marks they'd give with
   * those roles (`{intro?, recap?, credits?}`, positions: 1 = first, -1 = last)
   */
  @Post('chapter-roles/preview')
  previewChapterRoles(@Body() body: { fileIds: number[]; roles: unknown }) {
    return this.libraryService.previewChapterRoles(body?.fileIds, body?.roles);
  }

  /** `{fileIds, roles}` → `{changed}`; roles null: from the names again */
  @Post('chapter-roles')
  setChapterRoles(@Body() body: { fileIds: number[]; roles: unknown }) {
    return this.libraryService.setChapterRoles(body?.fileIds, body?.roles);
  }

  /** every automatic match searched again; answers when done */
  @Post('artwork/refetch')
  refetchArtwork() {
    return this.libraryService.refetchArtwork();
  }

  /** picks the match by hand: `{tmdb: <id or link>}`, `{tmdb: null}` for none */
  @Post('artwork/:id')
  setArtwork(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { tmdb: unknown },
  ) {
    return this.libraryService.setArtwork(id, body?.tmdb ?? null);
  }

  /** back to the automatic match */
  @Post('artwork/:id/auto')
  resetArtwork(@Param('id', ParseIntPipe) id: number) {
    return this.libraryService.resetArtwork(id);
  }
}

/** the aliases are contains rules now */
@Controller('aliases')
export class AliasesRedirectController {
  @Get()
  @Redirect('/library#rules')
  redirect() {
    return;
  }
}
