import { describe, expect, it } from 'vitest';
import {
  checkSaIdNumber,
  diffEntries,
  diffEntryKeys,
  entryKey,
  nameSimilarity,
  normaliseName,
  openListFile,
  parseCsv,
  parseListFile,
  screenSubject,
  type ScreeningEntry,
} from '../screening';

const options = { threshold: 85, useDateOfBirth: true };

describe('name comparison', () => {
  it('ignores accents, case, punctuation and word order', () => {
    expect(normaliseName('  Müller-Nkosi,  José ')).toBe('muller nkosi jose');
    expect(nameSimilarity('Mokoena, Thandi', 'thandi mokoena')).toBe(100);
  });

  it('treats a middle initial as noise', () => {
    expect(nameSimilarity('Thandi Mokoena', 'Thandi P. Mokoena')).toBe(100);
  });

  it('scores a close variant high and a different person low', () => {
    expect(nameSimilarity('Thandi Mokoena', 'Thandiwe Mokoena')).toBeGreaterThanOrEqual(90);
    expect(nameSimilarity('Thandi Mokoena', 'Pieter van der Merwe')).toBeLessThan(75);
  });

  it('does not let one shared word carry a whole match', () => {
    expect(nameSimilarity('Mokoena', 'Thandi Peter Mokoena')).toBeLessThan(85);
  });
});

describe('screenSubject', () => {
  const entries: ScreeningEntry[] = [
    { name: 'Thandiwe P Mokoena', dob: '1971', details: 'Member of a mayoral committee' },
    { name: 'Someone Else', aliases: ['Thandi Mokoena'], dob: '1985-03-12' },
    { name: 'Unrelated Person', idNumber: '8503120834086' },
    { name: 'Far Away Name' },
  ];

  it('finds close names and says why each one matched', () => {
    const matches = screenSubject({ name: 'Thandi Mokoena', dob: '1985-03-12' }, entries, options);
    expect(matches.map((m) => m.entry.name)).toEqual(['Someone Else', 'Thandiwe P Mokoena']);
    expect(matches[0].notes.join(' ')).toMatch(/alias/);
    expect(matches[1].notes.join(' ')).toMatch(/differs by 14 years/);
  });

  it('lowers the score for a different birth year but leaves the hit for a person to rule out', () => {
    const [withDob] = screenSubject({ name: 'Thandiwe Mokoena', dob: '1985-03-12' }, [entries[0]], {
      threshold: 70,
      useDateOfBirth: true,
    });
    const [without] = screenSubject({ name: 'Thandiwe Mokoena', dob: '1985-03-12' }, [entries[0]], {
      threshold: 70,
      useDateOfBirth: false,
    });
    expect(withDob.score).toBe(without.score - 15);
  });

  it('matches on an identical identity number whatever the name', () => {
    const matches = screenSubject(
      { name: 'Completely Different', idNumber: '850312 0834 08 6' },
      entries,
      options,
    );
    expect(matches).toHaveLength(1);
    expect(matches[0].score).toBe(100);
  });

  it('returns nothing for someone who is not on the list', () => {
    expect(screenSubject({ name: 'Ayesha Patel' }, entries, options)).toEqual([]);
  });
});

describe('reading list files', () => {
  it('reads a CSV with a header row, in any column order', () => {
    const { entries, format, skipped } = parseListFile(
      'Ref,Date of birth,Name,Aliases,Position\nA1,1971,"Mokoena, Thandiwe","T Mokoena; Thandi M",Councillor\nA2,,,,\n',
      'peps.csv',
    );
    expect(format).toBe('csv');
    expect(skipped).toBe(1);
    expect(entries).toEqual([
      {
        name: 'Mokoena, Thandiwe',
        aliases: ['T Mokoena', 'Thandi M'],
        dob: '1971',
        reference: 'A1',
        details: 'Councillor',
      },
    ]);
  });

  it('joins first name and surname columns, and reads semicolon files', () => {
    const { entries } = parseListFile('First names;Surname\nSipho;Dlamini\n', 'list.csv');
    expect(entries[0].name).toBe('Sipho Dlamini');
  });

  it('keeps the surname when first names sit in a column called Name or Full names', () => {
    const names = (header: string, row: string) =>
      parseListFile(`${header}\n${row}\n`, 'list.csv').entries.map((e) => e.name);
    expect(names('Name,Surname', 'Sipho,Dlamini')).toEqual(['Sipho Dlamini']);
    expect(names('Full names;Surname', 'Sipho Themba;Dlamini')).toEqual(['Sipho Themba Dlamini']);
    // A name column that already carries the surname is left alone.
    expect(names('Full name,First name,Surname', 'Sipho Dlamini,Sipho,Dlamini')).toEqual([
      'Sipho Dlamini',
    ]);
    expect(names('Name,Surname', '"Dlamini, Sipho",Dlamini')).toEqual(['Dlamini, Sipho']);
  });

  it('finds a person listed under separate Name and Surname columns', () => {
    const { entries } = parseListFile('Name,Surname\nSipho,Dlamini\n', 'list.csv');
    expect(screenSubject({ name: 'Sipho Dlamini' }, entries, options)).toHaveLength(1);
  });

  it('refuses a file that holds surnames or first names only: nobody could ever match', () => {
    expect(() => parseListFile('Surname,Office\nDlamini,Mayor\n', 'list.csv')).toThrow(
      /No name column was found/,
    );
    expect(() => parseListFile('First names,Office\nSipho,Mayor\n', 'list.csv')).toThrow(
      /No name column was found/,
    );
  });

  it('reads the header-less OFAC format', () => {
    const { entries, format } = parseListFile(
      '36,"AEROCARIBBEAN AIRLINES",-0- ,"CUBA",-0- ,-0- ,-0- ,-0- ,-0- ,-0- ,-0- ,-0- \n306,"DOE, John",individual,"SDGT",-0- ,-0- ,-0- ,-0- ,-0- ,-0- ,-0- ,"DOB 1960"\n',
      'sdn.csv',
    );
    expect(format).toBe('ofac-csv');
    expect(entries.map((e) => [e.name, e.kind])).toEqual([
      ['AEROCARIBBEAN AIRLINES', 'entity'],
      ['DOE, John', 'individual'],
    ]);
  });

  it('reads the UN consolidated XML the FIC republishes', () => {
    const xml = `<CONSOLIDATED_LIST><INDIVIDUALS><INDIVIDUAL><FIRST_NAME>JOHN</FIRST_NAME><SECOND_NAME>SAMPLE</SECOND_NAME><UN_LIST_TYPE>Al-Qaida</UN_LIST_TYPE><REFERENCE_NUMBER>QDi.001</REFERENCE_NUMBER><NATIONALITY><VALUE>Nowhere</VALUE></NATIONALITY><INDIVIDUAL_ALIAS><ALIAS_NAME>J Sample &amp; Co</ALIAS_NAME></INDIVIDUAL_ALIAS><INDIVIDUAL_DATE_OF_BIRTH><YEAR>1970</YEAR></INDIVIDUAL_DATE_OF_BIRTH><INDIVIDUAL_DOCUMENT><NUMBER>P123</NUMBER></INDIVIDUAL_DOCUMENT></INDIVIDUAL></INDIVIDUALS><ENTITIES><ENTITY><FIRST_NAME>SAMPLE FRONT</FIRST_NAME><REFERENCE_NUMBER>QDe.002</REFERENCE_NUMBER></ENTITY></ENTITIES></CONSOLIDATED_LIST>`;
    const { entries, format } = parseListFile(xml, 'consolidated.xml');
    expect(format).toBe('un-xml');
    expect(entries[0]).toEqual({
      name: 'JOHN SAMPLE',
      kind: 'individual',
      aliases: ['J Sample & Co'],
      dob: '1970',
      idNumber: 'P123',
      nationality: 'Nowhere',
      reference: 'QDi.001',
      details: 'Al-Qaida',
    });
    expect(entries[1]).toMatchObject({ name: 'SAMPLE FRONT', kind: 'entity' });
  });

  it('reads JSON and drops rows without a name', () => {
    const { entries, skipped } = parseListFile('[{"name":" A B "},{"x":1}]', 'x.json');
    expect(entries).toEqual([{ name: 'A B' }]);
    expect(skipped).toBe(1);
  });

  it('rejects a second JSON value after the array', () => {
    expect(() => parseListFile('[{"name":"First"}][{"name":"Second"}]', 'x.json')).toThrow(
      /not valid JSON/,
    );
    expect(() => parseListFile('[{"name":"First"}]  true', 'x.json')).toThrow(/not valid JSON/);
    const { entries } = parseListFile('[{"name":"First"}]\n', 'x.json');
    expect(entries).toEqual([{ name: 'First' }]);
  });

  it('says what is wrong when nothing usable is found', () => {
    expect(() => parseListFile('', 'x.csv')).toThrow(/empty/);
    expect(() => parseListFile('Name\n', 'x.csv')).toThrow(/No names/);
    expect(() => parseListFile('[oops', 'x.json')).toThrow(/not valid JSON/);
  });

  it('reads a long file in batches that add up to the same entries', () => {
    const lines = ['Name,Aliases,Date of birth,Reference,Details'];
    for (let i = 0; i < 1_200; i++) {
      lines.push(`Person ${i},"Alias ${i}; Other ${i}",1971,r${i},Office ${i}`);
    }
    lines.push(',missing,1971,r,x');
    const text = lines.join('\n');
    const whole = parseListFile(text, 'peps.csv');
    for (const size of [1, 100, 500]) {
      const reader = openListFile(text, 'peps.csv', size);
      const batched: ScreeningEntry[] = [];
      for (;;) {
        const batch = reader.next();
        if (!batch) break;
        expect(batch.length).toBeLessThanOrEqual(size);
        batched.push(...batch);
      }
      expect(batched).toEqual(whole.entries);
      expect(reader).toMatchObject({
        entries: whole.entries.length,
        skipped: whole.skipped,
        format: whole.format,
      });
    }
    expect(whole.skipped).toBe(1);
    expect(whole.entries[0]).toMatchObject({
      name: 'Person 0',
      aliases: ['Alias 0', 'Other 0'],
      dob: '1971',
      reference: 'r0',
    });
  });

  it('keeps quoted commas and newlines inside a cell', () => {
    expect(parseCsv('a,"b, c","d\ne"\r\n"x ""y"""')).toEqual([['a', 'b, c', 'd\ne'], ['x "y"']]);
  });
});

describe('diffEntries', () => {
  it('reports additions and removals between two versions', () => {
    const before = [{ name: 'A One' }, { name: 'B Two' }];
    const after = [{ name: 'a  one' }, { name: 'C Three' }];
    const diff = diffEntries(before, after);
    expect(diff.added).toEqual([{ name: 'C Three' }]);
    expect(diff.removed).toBe(1);
  });

  it('counts repeated keys per entry, including when the keys are split into buckets', () => {
    const before = [
      { name: 'A One', reference: '1' },
      { name: 'A One', reference: '1' },
      { name: 'B' },
    ];
    const after = [{ name: 'a one', reference: '1' }, { name: 'C' }, { name: 'C' }];
    const direct = diffEntryKeys(before.map(entryKey), after.map(entryKey));
    expect(direct).toEqual({
      added: diffEntries(before, after).added.length,
      removed: diffEntries(before, after).removed,
    });
    const bucketOf = (key: string, buckets: number) => {
      let hash = 2166136261;
      for (let i = 0; i < key.length; i++) {
        hash ^= key.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
      }
      return (hash >>> 0) % buckets;
    };
    let added = 0;
    let removed = 0;
    for (let bucket = 0; bucket < 8; bucket++) {
      const part = diffEntryKeys(
        before.map(entryKey).filter((key) => bucketOf(key, 8) === bucket),
        after.map(entryKey).filter((key) => bucketOf(key, 8) === bucket),
      );
      added += part.added;
      removed += part.removed;
    }
    expect({ added, removed }).toEqual(direct);
  });
});

describe('checkSaIdNumber', () => {
  it('accepts a well-formed number and reads the date of birth', () => {
    expect(checkSaIdNumber('800101 5009 08 7')).toEqual({ valid: true, dob: '1980-01-01' });
  });

  it('rejects a bad check digit, a bad date and the wrong length', () => {
    expect(checkSaIdNumber('8001015009088').valid).toBe(false);
    expect(checkSaIdNumber('8013015009087').valid).toBe(false);
    expect(checkSaIdNumber('12345').valid).toBe(false);
  });
});

describe('the result limit', () => {
  it('never drops an identity number match, and says when namesakes were left out', () => {
    const namesakes = Array.from({ length: 11 }, (_, i) => ({
      name: 'John Smith',
      reference: `N${i}`,
      idNumber: i === 10 ? '8001015009087' : '',
    }));
    const found = screenSubject({ name: 'John Smith', idNumber: '8001015009087' }, namesakes, {
      threshold: 85,
      useDateOfBirth: true,
      limit: 3,
    });
    expect(found[0].entry.reference).toBe('N10');
    expect(found[0].notes).toContain('Identity number is the same');
    expect(found).toHaveLength(4);
    expect(found[3].notes.join(' ')).toMatch(/7 more entries have a similar name/);
  });
});
