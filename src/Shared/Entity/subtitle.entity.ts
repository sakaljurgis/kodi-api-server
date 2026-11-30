import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

/**
 * A subtitle file found by a scan (src/Subtitles/). What's read from the text
 * is kept raw (cues, sound cues, a language guess); language, kind (full /
 * SDH / forced) and labels are derived when served, so the rules can change
 * without reading the files again.
 */
@Entity('subtitles')
export class SubtitleEntity {
  @PrimaryGeneratedColumn()
  id: number;

  /** absolute; a VobSub pair is kept as its .idx (the .sub next to it) */
  @Column()
  path: string;

  /** to the media folder, as files.relative_path */
  @Column({ name: 'relative_path' })
  relativePath: string;

  /** the video it belongs to (subtitle-match.ts); null = none found */
  @Column({ name: 'file_id', type: 'integer', nullable: true })
  fileId: number | null;

  /** which rule matched it (SubtitleMatch) */
  @Column({ type: 'varchar', nullable: true })
  match: string | null;

  /** SubtitleFormat: srt, ass, ssa, vtt, vobsub */
  @Column()
  format: string;

  /** bytes (the .idx of a VobSub pair) */
  @Column()
  size: number;

  /** sha1 of the bytes, to leave out a copy offered twice for one video */
  @Column({ type: 'varchar', nullable: true })
  hash: string | null;

  /** what the text was in (served as UTF-8); null for VobSub */
  @Column({ type: 'varchar', nullable: true })
  encoding: string | null;

  /** subtitle lines shown (cues); null if not read (VobSub) */
  @Column({ type: 'integer', nullable: true })
  cues: number | null;

  /** cues with a sound description ("(Music playing)", "[door closes]", ♪) */
  @Column({ name: 'sound_cues', type: 'integer', nullable: true })
  soundCues: number | null;

  /** ISO 639-1 guessed from the letters/words; null = can't tell */
  @Column({ name: 'text_language', type: 'varchar', nullable: true })
  textLanguage: string | null;

  /** gone from disk */
  @Column()
  deleted: boolean;

  /** when it was first found (ms epoch) */
  @Column({ name: 'added_at' })
  addedAt: number;
}
