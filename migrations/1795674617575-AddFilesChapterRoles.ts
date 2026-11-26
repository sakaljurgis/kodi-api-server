import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * which chapters are the intro/recap/credits, set by hand on /library
 * (JSON `{intro?, recap?, credits?}`: positions, 1 = first, -1 = last);
 * null = from the chapter names
 */
export class AddFilesChapterRoles1795674617575 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE files ADD COLUMN chapter_roles TEXT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE files DROP COLUMN chapter_roles`);
  }
}
