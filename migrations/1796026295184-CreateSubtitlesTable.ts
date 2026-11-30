import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * subtitle files found next to the videos (scans), each matched to a video
 * file (file_id) or to none; what's read from the text is kept raw, language,
 * kind and labels are derived when served (src/Subtitles/)
 */
export class CreateSubtitlesTable1796026295184 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `create table subtitles
       (
           id            INTEGER primary key autoincrement,
           path          VARCHAR not null unique,
           relative_path VARCHAR not null,
           file_id       INTEGER,
           match         VARCHAR(16),
           format        VARCHAR(8) not null,
           size          INTEGER not null,
           hash          VARCHAR(40),
           encoding      VARCHAR(16),
           cues          INTEGER,
           sound_cues    INTEGER,
           text_language VARCHAR(8),
           deleted       TINYINT default 0 not null,
           added_at      INTEGER not null
       );`,
    );
    await queryRunner.query(
      `create index subtitles_file_id on subtitles (file_id)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE subtitles`);
  }
}
