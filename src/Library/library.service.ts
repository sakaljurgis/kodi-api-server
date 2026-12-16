import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Not, Repository } from 'typeorm';
import { FileEntity } from '../Shared/Entity/file.entity';
import { TitleEntity } from '../Shared/Entity/title.entity';
import { TitleRulesService } from '../VideoFiles/TitleRules/title-rules.service';
import { TitleRule } from '../VideoFiles/TitleRules/title-rule';
import { VideoFilesFacade } from '../VideoFiles/video-files.facade';
import { getEpisode, isSample } from '../Shared/Util/file-order';
import { ArtworkService } from '../Artwork/artwork.service';
import { getMovieQuery, getTitleQuery } from '../Artwork/artwork-query';
import { imageUrl } from '../Artwork/artwork-index';
import { ArtworkEntity } from '../Shared/Entity/artwork.entity';
import { TitleTypeEnum } from '../Shared/Enum/title-type.enum';
import { JsonFileDataStorageService } from '../DataStorage/json-file-data-storage.service';
import { checkTitles } from './title-checks';
import {
  ChapterMarkers,
  getChapterMarkers,
  parseChapterRoles,
  parseChapters,
  toChapterRoles,
} from '../Shared/Util/chapters';

/** ids of the title checks marked as fine on the page (db/title-checks.json) */
const FINE_CHECKS_KEY = 'title-checks';

/** the /library page: titles, their files and the title rules */
@Injectable()
export class LibraryService {
  constructor(
    @InjectRepository(FileEntity)
    private readonly fileRepository: Repository<FileEntity>,
    @InjectRepository(TitleEntity)
    private readonly titleRepository: Repository<TitleEntity>,
    private readonly titleRulesService: TitleRulesService,
    private readonly videoFilesFacade: VideoFilesFacade,
    private readonly artworkService: ArtworkService,
    private readonly storage: JsonFileDataStorageService,
  ) {}

  /** titles that have files (not deleted), hidden ones too */
  async getData() {
    const files = await this.fileRepository.find({
      select: {
        id: true,
        titleId: true,
        relativePath: true,
        season: true,
        info: true,
        infos: true,
        fileName: true,
        hidden: true,
        deleted: true,
        duration: true,
        chapters: true,
        chapterRoles: true,
      },
      where: { deleted: false, relativePath: Not(IsNull()) },
    });
    const titleIds = new Set(files.map((file) => file.titleId));
    const titles = (
      await this.titleRepository.find({
        select: { id: true, title: true, type: true },
      })
    ).filter((title) => titleIds.has(title.id));

    // artwork: a title's (its first film for movies), then each film's
    const titleFiles = new Map<number, FileEntity[]>();
    for (const file of files) {
      titleFiles.set(file.titleId, [
        ...(titleFiles.get(file.titleId) ?? []),
        file,
      ]);
    }
    const titleById = new Map(titles.map((title) => [title.id, title]));
    const fileArtwork = new Map<number, string>();
    for (const file of files) {
      const title = titleById.get(file.titleId);
      if (title?.type === TitleTypeEnum.movie && !isSample(file)) {
        fileArtwork.set(file.id, getMovieQuery(file, title).key);
      }
    }
    const artwork = new Map(
      (await this.artworkService.getAll()).map((row) => [row.key, row]),
    );
    const rules = await this.titleRulesService.getRules();
    const checks = checkTitles(titles, titleFiles, artwork, rules);
    const fine = new Set(await this.getFineChecks());

    return {
      titles: titles.map((title) => {
        const keys = [
          getTitleQuery(title, titleFiles.get(title.id) ?? [])?.key,
          ...(titleFiles.get(title.id) ?? []).map((file) =>
            fileArtwork.get(file.id),
          ),
        ];
        return {
          ...title,
          artwork: [...new Set(keys.filter(Boolean))],
          // why it was probably parsed wrong (fine: looked at, it's right)
          checks: checks
            .get(title.id)
            ?.map((check) => ({ ...check, fine: fine.has(check.id) })),
        };
      }),
      files: files.map((file) => {
        const chapters = parseChapters(file.chapters);
        const roles = parseChapterRoles(file.chapterRoles);
        return {
          id: file.id,
          titleId: file.titleId,
          path: file.relativePath,
          season: file.season,
          episode: getEpisode(file),
          hidden: file.hidden,
          artwork: fileArtwork.get(file.id),
          // chapters: how many (null = not read yet); marks: what they mark
          chapters: chapters?.length ?? null,
          marks: chapters?.length
            ? markKinds(getChapterMarkers(chapters, file.duration, roles))
            : [],
          roles: roles ?? undefined,
        };
      }),
      rules,
      artwork: Object.fromEntries(
        [...artwork].map(([key, row]) => [key, this.describeArtwork(row)]),
      ),
    };
  }

  /** what the page shows of a match */
  private describeArtwork(row: ArtworkEntity) {
    return {
      id: row.id,
      type: row.type,
      query: row.query,
      year: row.year,
      tmdbId: row.tmdbId,
      tmdbTitle: row.tmdbTitle,
      tmdbYear: row.tmdbYear,
      poster: imageUrl(row.poster, 'w154'),
      link: row.tmdbId
        ? `https://www.themoviedb.org/${
            row.type === TitleTypeEnum.movie ? 'movie' : 'tv'
          }/${row.tmdbId}`
        : undefined,
      manual: row.manual,
      fetchedAt: row.fetchedAt,
    };
  }

  /** a title check was looked at: nothing wrong (or not fine after all) */
  async setCheckFine(id: unknown, fine: unknown) {
    if (typeof id !== 'string' || !id || typeof fine !== 'boolean') {
      throw new BadRequestException("a check's id and fine (boolean)");
    }
    const others = (await this.getFineChecks()).filter((other) => other !== id);
    await this.storage.set(FINE_CHECKS_KEY, fine ? [...others, id] : others);

    return {};
  }

  private getFineChecks(): Promise<string[]> {
    return this.storage.get<string[]>(FINE_CHECKS_KEY, []);
  }

  /** a TMDB id or link, or null for no artwork */
  async setArtwork(id: number, tmdb: unknown) {
    return this.describeArtwork(await this.artworkService.setMatch(id, tmdb));
  }

  /** searched again, automatically */
  async resetArtwork(id: number) {
    await this.artworkService.resetMatch(id);
    return {};
  }

  /** every automatic match searched again */
  async refetchArtwork() {
    await this.artworkService.refetch();
    return {};
  }

  async saveRule(rule: Partial<TitleRule>) {
    const rules = await this.titleRulesService.saveRule(rule);
    return { rules, changed: await this.videoFilesFacade.reparseTitles() };
  }

  async deleteRule(id: string) {
    const rules = await this.titleRulesService.deleteRule(id);
    return { rules, changed: await this.videoFilesFacade.reparseTitles() };
  }

  /** hides files from the lists or shows them again (a folder: all its files) */
  async setHidden(fileIds: unknown, hidden: unknown) {
    if (
      !Array.isArray(fileIds) ||
      !fileIds.every((id) => Number.isInteger(id)) ||
      typeof hidden !== 'boolean'
    ) {
      throw new BadRequestException('fileIds (numbers) and hidden (boolean)');
    }

    return { changed: await this.videoFilesFacade.setHidden(fileIds, hidden) };
  }

  /**
   * The files' chapters and what they'd mark with these roles (null: from
   * the names only), for the page's Chapters dialog.
   */
  async previewChapterRoles(fileIds: unknown, roles: unknown) {
    const { ids, chapterRoles } = this.checkChapterRoles(fileIds, roles);
    const files = ids.length
      ? await this.fileRepository.find({
          select: {
            id: true,
            relativePath: true,
            duration: true,
            chapters: true,
          },
          where: { id: In(ids) },
        })
      : [];

    return {
      files: files.map((file) => {
        const chapters = parseChapters(file.chapters);
        return {
          id: file.id,
          path: file.relativePath,
          duration: file.duration ?? null,
          chapters,
          markers: getChapterMarkers(chapters, file.duration, chapterRoles),
        };
      }),
    };
  }

  /** which chapters are the intro/recap/credits, null: from the names again */
  async setChapterRoles(fileIds: unknown, roles: unknown) {
    const { ids, chapterRoles } = this.checkChapterRoles(fileIds, roles);
    return {
      changed: await this.videoFilesFacade.setChapterRoles(ids, chapterRoles),
    };
  }

  private checkChapterRoles(fileIds: unknown, roles: unknown) {
    const chapterRoles = toChapterRoles(roles);
    if (
      !Array.isArray(fileIds) ||
      !fileIds.every((id) => Number.isInteger(id)) ||
      chapterRoles === undefined
    ) {
      throw new BadRequestException(
        'fileIds (numbers) and roles ({intro, recap, credits}: chapter positions, 1 = first, -1 = last; or null)',
      );
    }

    return { ids: fileIds as number[], chapterRoles };
  }

  async reparse() {
    return { changed: await this.videoFilesFacade.reparseTitles() };
  }

  readChapters() {
    return this.videoFilesFacade.readChapters();
  }

  getChapterReading() {
    return this.videoFilesFacade.getChapterReading();
  }
}

/** the kinds of marks, in play order */
function markKinds(markers: ChapterMarkers): string[] {
  return [
    ...new Set(markers.skip.map((segment) => segment.kind)),
    ...(markers.creditsAt !== null ? ['credits'] : []),
  ];
}
