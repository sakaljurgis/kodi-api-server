import { TitleTypeEnum } from '../../Shared/Enum/title-type.enum';
import { applyTitleRules, TitleRule, TitleRuleKind } from './title-rule';

const { movie, show } = TitleTypeEnum;

function rule(
  kind: keyof typeof TitleRuleKind,
  match: string,
  changes: Partial<TitleRule>,
): TitleRule {
  return {
    id: `${kind} ${match}`,
    kind: TitleRuleKind[kind],
    match,
    createdAt: 0,
    ...changes,
  };
}

describe('applyTitleRules', () => {
  it('without rules: a show if there is a season (0 too), else a movie', () => {
    expect(applyTitleRules([], 'a.mkv', { title: 'A' })).toEqual({
      title: 'A',
      type: movie,
      season: undefined,
      exactTitle: false,
    });
    expect(applyTitleRules([], 'a.mkv', { title: 'A', season: 0 })).toEqual({
      title: 'A',
      type: show,
      season: 0,
      exactTitle: false,
    });
  });

  describe('path rules', () => {
    it('are for a whole folder, not for one that only starts the same', () => {
      const rules = [rule('path', 'Some.Folder', { title: 'Fixed' })];
      const titleOf = (path: string) =>
        applyTitleRules(rules, path, { title: 'Parsed' }).title;

      expect(titleOf('Some.Folder/a.mkv')).toBe('Fixed');
      expect(titleOf('Some.Folder.2/a.mkv')).toBe('Parsed');
    });

    it("a file's own rule wins over its folder's", () => {
      const rules = [
        rule('path', 'Folder', { title: 'Folder title' }),
        rule('path', 'Folder/b.mkv', { title: 'File title' }),
      ];
      expect(applyTitleRules(rules, 'Folder/b.mkv', { title: 'P' }).title).toBe(
        'File title',
      );
    });

    it('set the type and season', () => {
      const rules = [rule('path', 'Folder', { type: show, season: 3 })];
      expect(
        applyTitleRules(rules, 'Folder/a.mkv', { title: 'P' }),
      ).toMatchObject({ title: 'P', type: show, season: 3 });
    });

    it('a show without a season gets season 1, so that it is listed', () => {
      const rules = [rule('path', 'Folder', { type: show })];
      expect(
        applyTitleRules(rules, 'Folder/a.mkv', { title: 'P' }).season,
      ).toBe(1);
    });
  });

  describe('contains rules', () => {
    const rules = [rule('contains', 'James Bond', { title: '007' })];

    it('match in any case', () => {
      expect(
        applyTitleRules(rules, 'a.mkv', { title: 'ian fleming james bond 3' }),
      ).toMatchObject({ title: '007', exactTitle: true });
    });

    it("don't change what a path rule named", () => {
      const named = rule('path', 'a.mkv', { title: 'James Bond Documentary' });
      expect(
        applyTitleRules([...rules, named], 'a.mkv', { title: 'James Bond' })
          .title,
      ).toBe('James Bond Documentary');
    });
  });

  describe('title rules', () => {
    it('rename one type only, if set', () => {
      const rules = [rule('title', 'Fargo', { title: 'F', matchType: show })];
      expect(applyTitleRules(rules, 'a', { title: 'fargo' }).title).toBe(
        'fargo',
      );
      expect(
        applyTitleRules(rules, 'a', { title: 'fargo', season: 1 }).title,
      ).toBe('F');
    });

    it('are followed on (merged, then merged again)', () => {
      const rules = [
        rule('title', 'B', { title: 'C', type: show }),
        rule('title', 'A', { title: 'B' }),
      ];
      expect(applyTitleRules(rules, 'a', { title: 'A' })).toMatchObject({
        title: 'C',
        type: show,
        season: 1,
      });
    });

    it('that go round in a circle end', () => {
      const rules = [
        rule('title', 'A', { title: 'B' }),
        rule('title', 'B', { title: 'A' }),
      ];
      expect(applyTitleRules(rules, 'a', { title: 'A' }).title).toBe('A');
    });
  });
});
