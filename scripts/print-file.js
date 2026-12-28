import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { Agent } from 'node:https';
import { extname, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import axios from 'axios';
import { read, utils } from '@e965/xlsx';
import { Builder, parseStringPromise } from 'xml2js';
import { parseDymoPrinters } from './dymo-printers.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const help = `npm run etiketter -- FIL.xlsx|FIL.csv [val]
  --storlek liten|stor    Välj standardmallens storlek och skrivare
  --mall FIL.label        Egen DYMO-mall med fast pappersstorlek
  --format REGEX          Bryt raden efter träffen, t.ex. "nm,"
  --ersatt TEXT           Egen ersättning ($1 för grupp 1, // för ny rad)
  --streckkod ja|nej      Skriv ut med eller utan streckkod
  --kopior ANTAL          Kopior per rad (standard 1)
  --skrivare NAMN         Ersätt skrivarens standardnamn
  --test                  Spara första etiketten som FIL.preview.png via DYMO
  --skriv-ut              Skriv ut utan frågor

Ange bara filen för guidade val. Utan frågor används liten etikett
med streckkod som standard. Filen ska ha rubrikerna Benämning och
Streckkod (valfri vid --streckkod nej).`;

function formatNames(items, pattern, replacement) {
    if (!pattern) {
        if (replacement !== undefined) throw new Error('--ersatt kräver --format.');
        return;
    }
    let regex;
    try {
        regex = new RegExp(pattern, 'gi');
    } catch (error) {
        throw new Error('Ogiltigt reguljärt uttryck: ' + error.message);
    }
    const text = replacement?.replaceAll('//', '\n');
    let changed = 0;
    for (const item of items) {
        const name = text === undefined
            ? item.name.replace(regex, match => match + '\n').replace(/\n[ \t]+/g, '\n').trimEnd()
            : item.name.replace(regex, text);
        if (!name.trim()) throw new Error('Tom benämning efter formatering på rad ' + item.line + '.');
        if (name === item.name) continue;
        item.name = name;
        if (++changed <= 3) console.log('Rad ' + item.line + ':\n' + name);
    }
    console.log('Ändrade benämningar: ' + changed + ' av ' + items.length);
}

function ean13(value) {
    if (!/^\d{12,13}$/.test(value)) throw new Error('EAN-13 kräver 12 eller 13 siffror.');
    // DYMO adds the check digit itself.
    const digits = value.slice(0, 12);
    const sum = [...digits].reduce((n, d, i) => n + Number(d) * (i % 2 ? 3 : 1), 0);
    if (value.length === 13 && (sum + Number(value[12])) % 10 !== 0) {
        throw new Error('Fel kontrollsiffra för EAN-13.');
    }
    return digits;
}

function readRows(file, type) {
    const ext = extname(file).toLowerCase();
    if (!['.csv', '.xlsx'].includes(ext)) throw new Error('Välj en CSV- eller XLSX-fil.');
    const data = readFileSync(file);
    const book = ext === '.csv'
        ? read(data.toString('utf8').replace(/^\uFEFF/, ''), { type: 'string', raw: true })
        : read(data, { type: 'buffer', sheets: 0, cellStyles: true });
    const sheet = book.Sheets[book.SheetNames[0]];
    if (!sheet) throw new Error('Filen saknar kalkylblad.');
    const [header = [], ...rows] = utils.sheet_to_json(sheet, {
        header: 1, defval: '', raw: false, blankrows: true, range: 0,
    });
    const names = header.map(cell => cell.trim().toLowerCase());
    function column(name) {
        const index = names.indexOf(name);
        if (index < 0 || index !== names.lastIndexOf(name)) {
            throw new Error(`Första raden måste innehålla exakt en kolumn ”${name}”.`);
        }
        return index;
    }
    const title = column('benämning');
    const code = type && column('streckkod');
    const items = [];
    rows.forEach((row, i) => {
        // Keep original worksheet indexes for errors and numeric barcode lookups.
        if (sheet['!rows']?.[i + 1]?.hidden) return;
        if (!row.some(cell => cell.trim())) return;
        const line = i + 2;
        const name = row[title].trim();
        if (!name) throw new Error(`Rad ${line} saknar benämning.`);
        let barcode = '';
        if (type) {
            barcode = row[code].trim();
            // General format can display numeric Excel cells in scientific notation.
            const cell = sheet[utils.encode_cell({ r: i + 1, c: code })];
            if (cell?.t === 'n' && /e[+-]/i.test(barcode)) barcode = String(cell.v);
            if (!barcode) throw new Error(`Rad ${line} saknar streckkod.`);
            if (type === 'Ean13') {
                try {
                    barcode = ean13(barcode);
                } catch (error) {
                    throw new Error(`Rad ${line}: ${error.message}`);
                }
            }
        }
        items.push({ line, name, barcode });
    });
    if (!items.length) throw new Error('Filen innehåller inga artiklar.');
    return items;
}

async function loadTemplate(path, withCode) {
    const doc = await parseStringPromise(readFileSync(path, 'utf8'));
    const label = doc.DieCutLabel;
    const objects = label?.ObjectInfo ?? [];
    const texts = objects.flatMap(obj => obj.TextObject ?? []);
    const codes = objects.flatMap(obj => obj.BarcodeObject ?? []);
    const runs = texts[0]?.StyledText?.[0]?.Element;
    if (texts.length !== 1 || !runs?.length || codes.length > 1) {
        throw new Error('Mallen måste ha ett textfält och högst ett streckkodsfält.');
    }
    if (withCode && !codes[0]?.Type?.[0]) throw new Error('Mallen saknar streckkodsfält.');
    if (!withCode) label.ObjectInfo = objects.filter(obj => !obj.BarcodeObject);
    const textName = texts[0].Name?.[0];
    const codeName = withCode && codes[0].Name?.[0];
    if (!textName || (withCode && (!codeName || codeName === textName))) {
        throw new Error('Mallens utskriftsfält måste ha unika namn.');
    }
    texts[0].IsVariable = ['True'];
    if (withCode) codes[0].IsVariable = ['True'];
    runs.splice(1);
    const builder = new Builder();
    return {
        type: withCode && codes[0].Type[0],
        media: label.Id?.[0],
        renderSet(items) {
            const records = items.map(({ name, barcode }) => {
                const fields = [{ $: { Name: textName }, _: name }];
                if (withCode) fields.push({ $: { Name: codeName }, _: barcode });
                return { ObjectData: fields };
            });
            return new Builder({ headless: true, renderOpts: { pretty: false } })
                .buildObject({ LabelSet: { LabelRecord: records } });
        },
        render({ name, barcode }) {
            runs[0].String = [{ $: { 'xml:space': 'preserve' }, _: name }];
            if (withCode) codes[0].Text = [barcode];
            return builder.buildObject(doc);
        },
    };
}

function dymoClient() {
    const endpoint = process.env.DYMO_ENDPOINT || 'https://127.0.0.1:41951';
    return axios.create({
        baseURL: endpoint + '/DYMO/DLS/Printing/',
        httpsAgent: new Agent({ rejectUnauthorized: false }),
        timeout: 10000,
        maxRedirects: 0,
    });
}

async function savePreview(file, line, labelXml) {
    const path = resolve(file.slice(0, -extname(file).length) + '.preview.png');
    const params = new URLSearchParams({
        printerName: '', renderParamsXml: '', labelXml, labelSetXml: '',
    });
    const { data } = await dymoClient().post('RenderLabel', params);
    const encoded = typeof data === 'string' ? data.trim().replace(/^data:image\/png;base64,/i, '') : '';
    const png = Buffer.from(encoded, 'base64');
    if (png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
        throw new Error('DYMO RenderLabel returnerade ingen PNG-bild.');
    }
    writeFileSync(path, png);
    console.log(`Förhandsvisning av rad ${line}: ${path}`);
}

async function printBatch(printerName, copies, labelXml, labelSetXml) {
    const dymo = dymoClient();
    const printers = await parseDymoPrinters((await dymo.get('GetPrinters')).data);
    const connected = printers.filter(p => p.isConnected).map(p => p.name);
    if (!connected.includes(printerName)) {
        throw new Error(`Skrivaren är inte ansluten. Anslutna skrivare: ${connected.join(', ') || 'inga'}.`);
    }
    const printParamsXml = `<LabelWriterPrintParams><Copies>${copies}</Copies><PrintQuality>Text</PrintQuality></LabelWriterPrintParams>`;
    try {
        const response = await dymo.post('PrintLabel', new URLSearchParams({
            printerName, printParamsXml, labelXml, labelSetXml,
        }), { timeout: 120000 });
        if (String(response.data).trim().toLowerCase() === 'false') {
            throw new Error('DYMO nekade utskriften.');
        }
    } catch (error) {
        throw new Error(`Utskriftsjobbet kunde inte bekräftas. Kontrollera skrivarkön innan nytt försök. ${error.message}`);
    }
    console.log(`Hela listan skickades som ett utskriftsjobb till ${printerName}.`);
}

async function main() {
    const { values: opts, positionals } = parseArgs({
        allowPositionals: true,
        options: {
            storlek: { type: 'string' }, mall: { type: 'string' },
            format: { type: 'string' }, ersatt: { type: 'string' },
            streckkod: { type: 'string' }, kopior: { type: 'string' },
            skrivare: { type: 'string' }, test: { type: 'boolean' },
            'skriv-ut': { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
        },
    });
    if (opts.help) return console.log(help);
    if (positionals.length !== 1) throw new Error(help);
    if (opts.test && opts['skriv-ut']) throw new Error('Välj antingen --test eller --skriv-ut.');
    const env = process.env.PRINT_LABEL_ENV_FILE || resolve(root, '.env');
    if (existsSync(env)) process.loadEnvFile(env);
    const interactive = !opts.test && !opts['skriv-ut'] && process.stdin.isTTY;
    const rl = interactive ? createInterface({ input: process.stdin, output: process.stdout }) : null;
    async function choice(key, question, fallback) {
        if (opts[key] !== undefined) return opts[key];
        if (!rl) return fallback;
        const hint = fallback ? ` [${fallback}]` : '';
        return (await rl.question(`${question}${hint}: `)).trim() || fallback;
    }
    try {
        const size = await choice('storlek', 'Storlek (liten/stor)', 'liten');
        const code = await choice('streckkod', 'Streckkod (ja/nej)', 'ja');
        if (!['liten', 'stor'].includes(size)) throw new Error('Välj liten eller stor.');
        if (!['ja', 'nej'].includes(code)) throw new Error('Välj ja eller nej för streckkod.');
        const standard = resolve(root, 'labels', `${size}-${code === 'ja'}.label`);
        const path = await choice('mall', 'Mall (.label)', standard);
        const pattern = await choice('format', 'Radbryt efter (regex, t.ex. nm, eller Enter för oförändrat)', '');
        const replacement = pattern && opts.format === undefined
            ? await choice('ersatt', 'Ersättning ($1 för grupp 1, // för ny rad, Enter för radbrytning efter träffen)', undefined)
            : opts.ersatt;
        const copies = Number(await choice('kopior', 'Kopior per rad', '1'));
        if (!Number.isSafeInteger(copies) || copies < 1) throw new Error('Ange ett positivt heltal för kopior.');
        const printer = await choice('skrivare', 'Skrivare', size === 'stor'
            ? process.env.DYMO_PRINTER_LARGE || 'DYMO Etikett 2'
            : process.env.DYMO_PRINTER_SMALL || 'DYMO Etikett 1');
        const template = await loadTemplate(path, code === 'ja');
        const items = readRows(positionals[0], template.type);
        formatNames(items, pattern, replacement);
        console.log(`${path} (${template.media}) · Streckkod: ${code} · ${printer}`);
        console.log(`${items.length} rader × ${copies} kopior = ${items.length * copies} etiketter`);
        const labelXml = template.render(items[0]);
        if (opts.test) {
            console.log('Ingen utskrift skickad.');
            try {
                await savePreview(positionals[0], items[0].line, labelXml);
            } catch (error) {
                throw new Error(`Kunde inte spara förhandsvisningen: ${error.message}`);
            }
            return;
        }
        if (!opts['skriv-ut']) {
            if (!rl || (await rl.question('Skriv ut alla? (ja/nej) [nej]: ')).trim().toLowerCase() !== 'ja') {
                return console.log('Ingen utskrift skickad.');
            }
        }
        await printBatch(printer, copies, labelXml, template.renderSet(items));
    } finally {
        rl?.close();
    }
}

main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
});
