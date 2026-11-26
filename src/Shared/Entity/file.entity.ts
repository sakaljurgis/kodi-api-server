import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { TitleEntity } from './title.entity';
import { StreamProviderEnum } from '../Enum/stream-provider.enum';
import { TorrentEntity } from './torrent.entity';

@Entity('files')
export class FileEntity {
  @PrimaryColumn()
  id: number;

  @Column()
  path: string;

  @Column()
  deleted: boolean;

  @Column()
  size: number;

  @Column({ name: 'file_name' })
  fileName: string;

  @Column()
  infos: string;

  @Column()
  info: string;

  @Column({ name: 'title_id' })
  titleId: number;

  @ManyToOne(() => TitleEntity, (title) => title.files)
  @JoinColumn({ name: 'title_id' })
  title: TitleEntity;

  @Column()
  season: number | null;

  @Column()
  duration: number;

  @Column({ name: 'stream_provider' })
  streamProvider: StreamProviderEnum;

  @Column({ name: 'relative_path' })
  relativePath: string;

  @Column({ name: 'transmission_id' })
  transmissionId: number;

  @Column()
  linkomanija: boolean; //todo - not linkomanija, but mustSeed (e.g. for torrentleech also)

  @Column({ name: 'torrent_id' })
  torrentId: number;

  @ManyToOne(() => TorrentEntity, (torrent) => torrent.files)
  @JoinColumn({ name: 'torrent_id' })
  torrent: TorrentEntity;

  @Column({ type: 'float' })
  progress: number;

  /**
   * Hidden from the library's lists by hand (/library or a Kodi menu), e.g. a
   * release kept only for seeding; scans don't change it. Still playable by id.
   */
  @Column()
  hidden: boolean;

  /** when the file was first found (ms epoch); null if before this was kept */
  @Column({ name: 'added_at' })
  addedAt: number | null;

  /**
   * Its chapters as ffprobe read them, JSON `[{start, end, title}]` (s), see
   * Shared/Util/chapters.ts; null = not read yet, `[]` = none.
   */
  @Column({ type: 'text', nullable: true })
  chapters: string | null;

  /**
   * Which chapters are the intro/recap/credits, set by hand on /library,
   * JSON ChapterRoles `{intro?, recap?, credits?}` (positions: 1 = first,
   * -1 = last); null = from the chapter names. Scans don't change it.
   */
  @Column({ name: 'chapter_roles', type: 'text', nullable: true })
  chapterRoles: string | null;
}
