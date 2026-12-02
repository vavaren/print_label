import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import * as XLSX from '@e965/xlsx';
import { getPatternNames, normalizeLabelName } from '../client/src/pattern-names.js';

const workbookFile = new URL(
    './fixtures/Visma-artiklar-03012025.xlsx',
    import.meta.url,
);

function readWorkbookRows(file) {
    const workbook = XLSX.read(fs.readFileSync(file), { type: 'buffer' });
    const sheetName = workbook.SheetNames[0];
    assert.ok(sheetName, 'workbook should contain a worksheet');
    return XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], {
        header: 1,
        defval: '',
        raw: false,
    });
}

test('derives pattern names from 06xx Visma articles in the workbook fixture', () => {
    const [headers, ...rows] = readWorkbookRows(workbookFile);
    const groupIndex = headers.indexOf('Artikelgrupp');
    const nameIndex = headers.indexOf('Benämning');
    const group06xxRows = rows.filter((row) =>
        /^06\d{2}$/.test(String(row[groupIndex]).trim()),
    );
    const names = getPatternNames(headers, rows);

    assert.equal(group06xxRows.length, 432);
    assert.equal(
        group06xxRows.filter((row) =>
            /^(.+?)\s+metervara\b/i.test(String(row[nameIndex])),
        ).length,
        431,
    );
    assert.equal(names.length, 34);
    assert.deepEqual(new Set(names), new Set([
        'Arild',
        'Bordsfilt',
        'Båstad',
        'Classic',
        'Clublinne',
        'Davids harpa',
        'Domsten',
        'Gastronomi',
        'Grevie',
        'Gåsöga',
        'Herrgård',
        'Hov',
        'Kattegatt',
        'Kattvik',
        'Köksrutan',
        'Lervik',
        'Lin i kvadrat',
        'Linnea',
        'Lya',
        'Malen',
        'Mormor',
        'Royal',
        'Rutan',
        'Råå',
        'Skanör',
        'Skåne',
        'Småryd',
        'Sofiero',
        'Svinnsmart',
        'Torekov',
        'Troentorp',
        'Tylösand',
        'Vejby',
        'Viken',
    ]));
    assert.equal(
        normalizeLabelName('Köksrutan metervara handduk', names),
        'Metervara Köksrutan handduk',
    );
});

test('ignores articles outside group 06xx and 06xx articles without the marker', () => {
    const headers = ['Benämning', 'Artikelgrupp'];
    const rows = [
        ['Arild metervara bård', '0687'],
        ['Råå metervara tyg', '1600'],
        ['Unmarked article', '0600'],
    ];

    assert.deepEqual(getPatternNames(headers, rows), ['Arild']);
});

test('reorders a leading pattern name while preserving unmatched names', () => {
    const patterns = ['Köksrutan', 'Lin i kvadrat'];

    assert.equal(
        normalizeLabelName('Köksrutan metervara handduk', patterns),
        'Metervara Köksrutan handduk',
    );
    assert.equal(
        normalizeLabelName('Vanlig handduk', patterns),
        'Vanlig handduk',
    );
});
