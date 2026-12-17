import {
  addFiles,
  makeArtwork,
  makeFile,
  makeTitle,
} from '../../test/entities';
import { ArtworkEntity } from '../Shared/Entity/artwork.entity';
import { FileEntity } from '../Shared/Entity/file.entity';
import { TitleEntity } from '../Shared/Entity/title.entity';
import { TitleTypeEnum } from '../Shared/Enum/title-type.enum';
import { TitleRule, TitleRuleKind } from '../VideoFiles/TitleRules/title-rule';
import { checkTitles } from './title-checks';

const { movie, show } = TitleTypeEnum;

type Item = [TitleEntity, FileEntity[], ArtworkEntity?];

let nextId = 1;
const add = (title: string, type: TitleTypeEnum, paths: string[]) => {
  const titleEntity = makeTitle(nextId++, title, type);
  return {
    titleEntity,
    files: addFiles(
      titleEntity,
      paths.map((path) => makeFile(nextId++, path)),
    ),
  };
};

/** a movie file "<title>.2019.mkv"; [tmdb]: its name there, null = not found */
function makeMovie(title: string, tmdb?: string | null, tmdbId = nextId): Item {
  const { titleEntity, files } = add(title, movie, [
    title.replace(/ /g, '.') + '.2019.mkv',
  ]);
  const artwork =
    tmdb === undefined
      ? undefined
      : makeArtwork(`movie|${title.toLowerCase()}|2019`, {
          tmdbId: tmdb === null ? null : tmdbId,
          tmdbTitle: tmdb,
          tmdbYear: tmdb === null ? null : 2019,
        });
  return [titleEntity, files, artwork];
}

function makeShow(title: string, tmdb?: string, paths?: string[]): Item {
  const { titleEntity, files } = add(
    title,
    show,
    paths ?? [title.replace(/ /g, '.') + '.S01E01.mkv'],
  );
  return [
    titleEntity,
    files,
    tmdb &&
      makeArtwork(`show|${title.toLowerCase()}|`, {
        tmdbId: nextId++,
        tmdbTitle: tmdb,
      }),
  ];
}

/** the checks of each item, in order ([] if it's fine) */
function check(items: Item[], rules: TitleRule[] = []) {
  const checks = checkTitles(
    items.map(([title]) => title),
    new Map(items.map(([title, files]) => [title.id, files])),
    new Map(
      items
        .filter(([, , artwork]) => artwork)
        .map(([, , artwork]) => [artwork.key, artwork]),
    ),
    rules,
  );
  return items.map(([title]) => checks.get(title.id) ?? []);
}
const texts = (items: Item[], rules?: TitleRule[]) =>
  check(items, rules).map((checks) => checks.map(({ text }) => text));

const makeRule = (fields: Partial<TitleRule>): TitleRule => ({
  id: 'rule',
  kind: TitleRuleKind.title,
  match: 'Parsed',
  createdAt: 0,
  ...fields,
});

describe('checkTitles', () => {
  it("doesn't flag what's fine", () => {
    expect(
      texts([
        makeMovie('Some Movie', 'Some Movie'),
        makeMovie('Not Looked Up Yet'),
        makeShow('Some Show', 'Some Show'),
      ]),
    ).toEqual([[], [], []]);
  });

  describe('the same title twice', () => {
    it('by name, articles and "&" aside, to merge', () => {
      const items = [makeShow('The Law & Order'), makeShow('Law and Order')];
      const [first, second] = check(items);
      expect(first).toMatchObject([
        {
          text: 'Same name as “Law and Order”',
          other: items[1][0].id,
          merge: true,
        },
      ]);
      expect(second).toHaveLength(1);
    });

    it('a movie and a show', () => {
      const [checks] = check([makeMovie('Some Title'), makeShow('Some Title')]);
      expect(checks).toMatchObject([
        { text: 'Same name as the show “Some Title”', merge: false },
      ]);
    });

    it('by TMDB', () => {
      const [checks] = check([
        makeMovie('Film', 'Film Extraordinary', 5),
        makeMovie('Film Extraordinary', 'Film Extraordinary', 5),
      ]);
      expect(checks).toMatchObject([
        {
          text: 'Same on TMDB as “Film Extraordinary”: “Film Extraordinary” (2019)',
          merge: true,
        },
      ]);
    });

    it("isn't when TMDB has them as two", () => {
      expect(
        texts([
          makeMovie('Descendants', 'Descendants', 1),
          makeMovie('The Descendants', 'The Descendants', 2),
        ]),
      ).toEqual([[], []]);
    });
  });

  describe('release words in the name', () => {
    it.each([
      ['Some Movie 1080p BluRay', 'Some Movie'],
      ['Some Movie LT EN', 'Some Movie'],
      ['Some Movie Dualogy', 'Some Movie'],
      ['Some Movie [x', 'Some Movie'],
    ])('%s → %s', (title, rename) => {
      expect(check([makeMovie(title)])[0]).toMatchObject([{ rename }]);
    });

    it("aren't when TMDB's name has them", () => {
      expect(
        texts([makeMovie('A Complete Unknown', 'A Complete Unknown')]),
      ).toEqual([[]]);
      expect(texts([makeShow('Charlottes Web', "Charlotte's Web")])).toEqual([
        [],
      ]);
    });

    it('"En" and "Lt" in a name are words', () => {
      expect(texts([makeMovie('En Man')])).toEqual([[]]);
    });
  });

  describe("a name that isn't TMDB's", () => {
    it('can be renamed', () => {
      expect(check([makeMovie('Desas', 'Des')])[0]).toMatchObject([
        { text: 'TMDB calls it “Des” (2019)', rename: 'Des' },
      ]);
    });

    it("isn't a problem when TMDB's is longer", () => {
      expect(
        texts([makeMovie('Police Academy', 'Police Academy 2 First Task')]),
      ).toEqual([[]]);
    });

    it('nor when the match was picked by hand, or a rule named it', () => {
      const [title, files, artwork] = makeMovie('Desas', 'Des');
      expect(texts([[title, files, { ...artwork, manual: true }]])).toEqual([
        [],
      ]);
      expect(
        texts([[title, files, artwork]], [makeRule({ title: 'Desas' })]),
      ).toEqual([[]]);
    });
  });

  it('nothing found on TMDB', () => {
    expect(texts([makeMovie('Sme Mvie', null)])).toEqual([
      ['Nothing found on TMDB for “sme mvie” (2019)'],
    ]);
  });

  describe('movie or show', () => {
    it('a show without episode numbers', () => {
      const item = makeShow('Some Show', undefined, ['Some Show S01/Film.mkv']);
      expect(check([item])[0]).toMatchObject([{ type: movie }]);
    });

    it('a movie with episode numbers', () => {
      const { titleEntity, files } = add('Some Movie', movie, [
        'Some Movie/Episode 2.mkv',
      ]);
      expect(check([[titleEntity, files]])[0]).toMatchObject([{ type: show }]);
    });

    it('a movie with 3 files shorter than a film', () => {
      const { titleEntity, files } = add('Some Movie', movie, [
        'Some Movie/One.mkv',
        'Some Movie/Two.mkv',
        'Some Movie/Three.mkv',
      ]);
      expect(check([[titleEntity, files]])[0]).toMatchObject([
        { text: '3 files shorter than a film: a show?', type: show },
      ]);
      // a hidden one doesn't count
      files[0].hidden = true;
      expect(check([[titleEntity, files]])).toEqual([[]]);
    });

    it("isn't asked when a rule set the type", () => {
      const item = makeShow('Some Show', undefined, ['Folder S01/Film.mkv']);
      const rule = makeRule({
        kind: TitleRuleKind.path,
        match: 'Folder S01',
        type: show,
      });
      expect(texts([item], [rule])).toEqual([[]]);
    });
  });

  it('"It\'s fine" ids stay the same, and change with the reason', () => {
    const idOf = (item: Item) => check([item])[0][0].id;
    expect(idOf(makeMovie('Desas', 'Des', 7))).toBe(
      idOf(makeMovie('Desas', 'Des', 7)),
    );
    expect(idOf(makeMovie('Desas', 'Des', 7))).not.toBe(
      idOf(makeMovie('Desas', 'Other', 8)),
    );
  });
});
