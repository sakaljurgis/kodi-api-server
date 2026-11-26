import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * when the file was last finished (watched at the end or marked watched), ms
 * since epoch; played again after that and not finished again = a rewatch in
 * progress. Watched rows without a resume point were finished at their last play.
 */
export class AddWatchStateFinishedAt1795678944832
  implements MigrationInterface
{
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE watch_state ADD COLUMN finished_at INTEGER NULL`,
    );
    await queryRunner.query(
      `UPDATE watch_state SET finished_at = last_played
       WHERE watched = 1 AND position = 0`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE watch_state DROP COLUMN finished_at`);
  }
}
