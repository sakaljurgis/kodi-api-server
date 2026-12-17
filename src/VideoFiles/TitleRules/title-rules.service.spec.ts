import { BadRequestException } from '@nestjs/common';
import { JsonFileDataStorageService } from '../../DataStorage/json-file-data-storage.service';
import { TitleTypeEnum } from '../../Shared/Enum/title-type.enum';
import { TitleRule, TitleRuleKind } from './title-rule';
import { TitleRulesService } from './title-rules.service';

const { movie, show } = TitleTypeEnum;

/** the service with [stored] as what's in the db folder */
function makeService(stored: Record<string, unknown> = {}) {
  const storage = {
    get: async (key: string, fallback: unknown) => stored[key] ?? fallback,
    set: async (key: string, data: unknown) => {
      stored[key] = data;
    },
  } as unknown as JsonFileDataStorageService;

  return new TitleRulesService(storage);
}

const titleRule = (fields: Partial<TitleRule>) => ({
  kind: TitleRuleKind.title,
  ...fields,
});

describe('TitleRulesService', () => {
  it('starts from the old aliases, once', async () => {
    const stored: Record<string, unknown> = { aliases: [['bond', '007']] };
    const expected = [
      { kind: TitleRuleKind.contains, match: 'bond', title: '007' },
    ];
    expect(await makeService(stored).getRules()).toMatchObject(expected);

    stored.aliases = [['other', 'Other']];
    expect(await makeService(stored).getRules()).toMatchObject(expected);
  });

  it('saves a rule, in place of one for the same title', async () => {
    const stored = {};
    const service = makeService(stored);
    await service.saveRule(titleRule({ match: 'Parsed', title: 'One' }));
    await service.saveRule(titleRule({ match: 'parsed', title: 'Two' }));

    const rules = await makeService(stored).getRules();
    expect(rules.map((rule) => rule.title)).toEqual(['Two']);
  });

  it('the opposite of a rule undoes it', async () => {
    const service = makeService();
    await service.saveRule(titleRule({ match: 'A', title: 'B' }));
    expect(
      await service.saveRule(titleRule({ match: 'B', title: 'A' })),
    ).toEqual([]);

    await service.saveRule(
      titleRule({ match: 'A', matchType: movie, type: show }),
    );
    expect(
      await service.saveRule(
        titleRule({ match: 'A', matchType: show, type: movie }),
      ),
    ).toEqual([]);
  });

  it.each<[string, Partial<TitleRule>]>([
    ['nothing to match', titleRule({ match: ' ', title: 'A' })],
    ['nothing changed', titleRule({ match: 'A', title: 'A' })],
    [
      'a contains rule without a title',
      { kind: TitleRuleKind.contains, match: 'a', type: show },
    ],
    ['a season below 1', { kind: TitleRuleKind.path, match: 'a', season: 0 }],
    ['an unknown kind', { kind: 'other' as TitleRuleKind, match: 'a' }],
  ])('refuses %s', async (_, rule) => {
    await expect(makeService().saveRule(rule)).rejects.toThrow(
      BadRequestException,
    );
  });
});
