import {
  decodeSubtitle,
  getSubtitleStats,
  guessLanguage,
} from './subtitle-text';

/** [text] in an encoding Node can't write, by its bytes over 127 */
function encode(text: string, bytes: Record<string, number>): Buffer {
  return Buffer.from(
    [...text].map((letter) => bytes[letter] ?? letter.charCodeAt(0)),
  );
}

describe('decodeSubtitle', () => {
  const text = 'Ačiū, labas!';

  it('UTF-8, with or without a BOM (dropped)', () => {
    const expected = { text, encoding: 'utf-8' };
    expect(decodeSubtitle(Buffer.from(text))).toEqual(expected);
    expect(decodeSubtitle(Buffer.from('\ufeff' + text))).toEqual(expected);
  });

  it('UTF-16, by its BOM', () => {
    const littleEndian = Buffer.from('\ufeff' + text, 'utf16le');
    expect(decodeSubtitle(littleEndian)).toEqual({
      text,
      encoding: 'utf-16le',
    });
    expect(decodeSubtitle(Buffer.from(littleEndian).swap16())).toEqual({
      text,
      encoding: 'utf-16be',
    });
  });

  it('else Windows-1257 (Lithuanian)…', () => {
    const bytes = encode(text, { č: 0xe8, ū: 0xfb });
    expect(decodeSubtitle(bytes)).toEqual({ text, encoding: 'windows-1257' });
  });

  it('…or Windows-1251 when that makes it Cyrillic', () => {
    const bytes = encode('Привет', {
      П: 0xcf,
      р: 0xf0,
      и: 0xe8,
      в: 0xe2,
      е: 0xe5,
      т: 0xf2,
    });
    expect(decodeSubtitle(bytes)).toEqual({
      text: 'Привет',
      encoding: 'windows-1251',
    });
  });
});

describe('getSubtitleStats', () => {
  it('counts the cues of an SRT, and those with sounds', () => {
    const srt = [
      '1\r\n00:00:01,000 --> 00:00:02,000\r\nHello.',
      '2\r\n00:00:03,000 --> 00:00:04,000\r\n<i>(Music playing)</i>',
      '3\r\n00:00:05,000 --> 00:00:06,000\r\n- [door closes]\r\n- Who is it?',
      '4\r\n00:00:07,000 --> 00:00:08,000\r\n♪ La la la ♪',
      '5\r\n00:00:09,000 --> 00:00:10,000\r\nHe said (quietly) no.',
    ].join('\r\n\r\n');
    expect(getSubtitleStats(srt, 'srt')).toEqual({ cues: 5, soundCues: 3 });
  });

  it('a WebVTT header is no cue', () => {
    const vtt = 'WEBVTT\n\n00:01.000 --> 00:02.000\nHello.\n';
    expect(getSubtitleStats(vtt, 'vtt')).toEqual({ cues: 1, soundCues: 0 });
  });

  it('counts the dialogue lines of an ASS', () => {
    const ass = [
      '[Events]',
      'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
      'Dialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,Well, hello.',
      'Comment: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,(not shown)',
      'Dialogue: 0,0:00:03.00,0:00:04.00,Default,,0,0,0,,{\\i1}(thunder)',
    ].join('\n');
    expect(getSubtitleStats(ass, 'ass')).toEqual({ cues: 2, soundCues: 1 });
  });
});

describe('guessLanguage', () => {
  it.each([
    [
      'en',
      "What is it that you want? I don't know, and this is the end of it. ",
    ],
    [
      'lt',
      'Aš nežinau, ką tu čia darai. Mūsų namuose įvyko kažkas keisto, žinok. ',
    ],
    [
      'lv',
      'Es nezinu, ko tu šeit dari. Mūsu mājās notika kaut kas dīvains, zēns. ',
    ],
    [
      'pl',
      'Nie wiem, co ty tu robisz. Coś się stało, właśnie żona przyszła późno. ',
    ],
    [
      'cs',
      'Nevím, co tady děláš. Přišel jsem domů a něco se stalo, řekni mi to. ',
    ],
    ['ru', 'Я не знаю, что ты здесь делаешь. В нашем доме случилось что-то. '],
    [
      'uk',
      'Я не знаю, що ти тут робиш. У нашій оселі щось трапилося, їй-богу. ',
    ],
    // not one it knows
    [
      null,
      'Jeg vet ikke hva du gjør her. Det skjedde noe rart hjemme hos oss. ',
    ],
  ])('%s', (language, text) => {
    expect(guessLanguage(text.repeat(10))).toBe(language);
  });

  it("doesn't guess from a few words", () => {
    expect(guessLanguage('What is it that you want?')).toBeNull();
  });
});
