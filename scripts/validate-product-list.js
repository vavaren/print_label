import { readFileSync } from 'node:fs';
import { read, utils } from '@e965/xlsx';

const requiredColumns = ['Artikelnummer', 'Benämning', 'Streckkod', 'Artikelgrupp'];

try {
    const workbook = read(readFileSync(process.argv[2]), { type: 'buffer', sheets: 0 });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    if (!sheet) throw new Error('Excel-filen saknar ett kalkylblad.');
    const [header = [], ...rows] = utils.sheet_to_json(sheet, {
        header: 1, defval: '', raw: false, range: 0,
    });
    const columns = header.map((cell) => String(cell).trim());
    const missing = requiredColumns.filter((column) => !columns.includes(column));
    if (missing.length) {
        throw new Error(`Första raden saknar kolumner: ${missing.join(', ')}.`);
    }
    console.log(rows.filter((row) => row.some((cell) => String(cell).trim() !== '')).length);
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
}
