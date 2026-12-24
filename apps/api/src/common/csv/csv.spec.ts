import { CSV_BOM, csvCell, toCsv } from './csv.js';

describe('CSV writer (M12)', () => {
  it.each([
    ['=HYPERLINK("http://evil","x")', `"'=HYPERLINK(""http://evil"",""x"")"`],
    ['+36301234567', "'+36301234567"],
    ['-2+3', "'-2+3"],
    ['@SUM(A1)', "'@SUM(A1)"],
    ['\tcmd', "'\tcmd"],
    ['\rcmd', `"'\rcmd"`],
  ])('neutralizes a formula start: %j', (input, expected) => {
    expect(csvCell(input)).toBe(expected);
  });

  it('quotes commas, quotes and line breaks, and leaves plain text alone', () => {
    expect(csvCell('Smith, Ann')).toBe('"Smith, Ann"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('two\nlines')).toBe('"two\nlines"');
    expect(csvCell('Pécs')).toBe('Pécs');
    expect(csvCell(null)).toBe('');
    expect(csvCell(42)).toBe('42');
    expect(csvCell(-3)).toBe('-3'); // numbers are data, not formulas
  });

  it('writes a BOM, a header and CRLF line ends', () => {
    expect(toCsv(['a', 'b'], [['1', '2'], ['x,y', null]])).toBe(`${CSV_BOM}a,b\r\n1,2\r\n"x,y",\r\n`);
  });
});
