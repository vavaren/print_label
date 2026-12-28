import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { utils, write } from '@e965/xlsx';
import { parseStringPromise } from 'xml2js';

async function records(job) {
    const { LabelSet } = await parseStringPromise(job.labelSetXml);
    return LabelSet.LabelRecord.map(record => Object.fromEntries(
        record.ObjectData.map(field => [field.$.Name, field._]),
    ));
}

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

async function setup(t, data, ext = 'csv', failAt = 0) {
    const dir = mkdtempSync(join(tmpdir(), 'print-file-'));
    const file = join(dir, 'artiklar.' + ext);
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    writeFileSync(file, data);
    const jobs = [];
    const previews = [];
    const server = createServer(async (req, res) => {
        if (req.url === '/DYMO/DLS/Printing/GetPrinters') {
            res.end('<Printers><LabelWriterPrinter><Name>Test</Name><IsConnected>True</IsConnected></LabelWriterPrinter></Printers>');
            return;
        }
        let body = '';
        for await (const chunk of req) body += chunk;
        if (req.url === '/DYMO/DLS/Printing/RenderLabel') {
            previews.push(Object.fromEntries(new URLSearchParams(body)));
            res.end(png);
            return;
        }
        assert.equal(req.url, '/DYMO/DLS/Printing/PrintLabel');
        jobs.push(Object.fromEntries(new URLSearchParams(body)));
        res.statusCode = jobs.length === failAt ? 500 : 200;
        res.end();
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => server.close());
    const run = (...args) => promisify(execFile)(process.execPath,
        ['scripts/print-file.js', file, '--skrivare', 'Test', ...args], {
            env: { ...process.env, PRINT_LABEL_ENV_FILE: join(dir, '.env'),
                DYMO_ENDPOINT: 'http://127.0.0.1:' + server.address().port },
        });
    return { jobs, run, previews, previewPath: join(dir, 'artiklar.preview.png') };
}

test('CSV preserves zeros, quoted Swedish text, order and copies', async t => {
    const { jobs, run } = await setup(t, '\uFEFFStreckkod;Benämning\r\n0123456789012;"Å; Ä & <Ö>"\r\n\r\n123456789012;B');
    await run('--skriv-ut', '--storlek', 'stor', '--kopior', '2');
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0].printerName, 'Test');
    assert.match(jobs[0].printParamsXml, /<Copies>2<\/Copies>/);
    assert.match(jobs[0].labelXml, /Small30334/);
    assert.match(jobs[0].labelXml, /Å; Ä &amp; &lt;Ö&gt;/);
    assert.match(jobs[0].labelXml, /<Text>012345678901<\/Text>/);
    assert.deepEqual(await records(jobs[0]), [
        { Text: 'Å; Ä & <Ö>', Barcode: '012345678901' },
        { Text: 'B', Barcode: '123456789012' },
    ]);
});

test('XLSX uses displayed zeros and accepts a custom template', async t => {
    const book = utils.book_new();
    const sheet = utils.aoa_to_sheet([['benämning', 'streckkod'], ['Dold', ''], ['Vara', 12345678901]]);
    sheet['!rows'] = [null, { hidden: true }];
    sheet.B3.z = '000000000000';
    utils.book_append_sheet(book, sheet);
    const { jobs, run, previews } = await setup(t, write(book, { type: 'buffer', bookType: 'xlsx' }), 'xlsx');
    await run('--test', '--mall', 'labels/tester-2-liten.label');
    assert.equal(jobs.length, 0);
    await run('--skriv-ut', '--mall', 'labels/tester-2-liten.label');
    assert.equal(previews[0].labelXml, jobs[0].labelXml);
    assert.equal(jobs.length, 1);
    assert.match(jobs[0].labelXml, /MultiPurpose11355/);
    assert.deepEqual(await records(jobs[0]), [{ TEXT: 'Vara', STRECKKOD: '012345678901' }]);
    assert.match(jobs[0].labelXml, /<Text>012345678901<\/Text>/);
});

test('test saves only the first formatted label and never prints', async t => {
    const { jobs, run, previews, previewPath } = await setup(t,
        'Benämning;Streckkod\n\nLingarn 10 Nm, blå;0123456789012\nGarn;123456789012');
    await run('--test', '--format', 'nm,', '--kopior', '3');
    assert.equal(jobs.length, 0);
    assert.equal(previews.length, 1);
    assert.match(previews[0].labelXml, /Lingarn 10 Nm,\nblå/);
    assert.match(previews[0].labelXml, /<Text>012345678901<\/Text>/);
    assert.deepEqual(readFileSync(previewPath), Buffer.from(png, 'base64'));
});

test('no barcode column needed without codes, dry run never prints', async t => {
    const { jobs, run } = await setup(t, 'Benämning,Pris\nVara,2');
    await run('--test', '--streckkod', 'nej');
    assert.equal(jobs.length, 0);
    await run('--skriv-ut', '--streckkod', 'nej', '--mall', 'labels/liten-true.label');
    assert.doesNotMatch(jobs[0].labelXml, /BarcodeObject/);
    assert.match(jobs[0].labelXml, /<IsVariable>True<\/IsVariable>/);
    assert.deepEqual(await records(jobs[0]), [{ TEXT: 'Vara' }]);
});

test('invalid later row prevents all printing', async t => {
    const { jobs, run } = await setup(t, 'Benämning,Streckkod\nA,123456789012\nB,0123456789013');
    await assert.rejects(run('--skriv-ut'), /Rad 3.*kontrollsiffra/);
    assert.equal(jobs.length, 0);
});

test('format names with line breaks or capture groups before printing', async t => {
    const { jobs, run } = await setup(t, 'Benämning;Streckkod\nLingarn 10 Nm,   blå;0123456789012\nGarn;123456789012');
    await run('--skriv-ut', '--format', 'nm,');
    assert.match(jobs[0].labelXml, /Lingarn 10 Nm,\nblå/);
    assert.match(jobs[0].labelXml, /<Text>012345678901<\/Text>/);
    assert.deepEqual(await records(jobs[0]), [
        { TEXT: 'Lingarn 10 Nm,\nblå', STRECKKOD: '012345678901' },
        { TEXT: 'Garn', STRECKKOD: '123456789012' },
    ]);
    const { stdout } = await run('--test', '--format', '(nm), +', '--ersatt', '$1//Färg: ');
    assert.match(stdout, /Lingarn 10 Nm\nFärg: blå/);
    await assert.rejects(run('--skriv-ut', '--format', '['), /Ogiltigt/);
    await assert.rejects(run('--skriv-ut', '--format', '^Garn$', '--ersatt='), /Tom benämning/);
    assert.equal(jobs.length, 1);
});

test('one request for all rows even when DYMO fails, without retries', async t => {
    const { jobs, run } = await setup(t, 'Benämning\nA\nB\nC', 'csv', 1);
    await assert.rejects(run('--skriv-ut', '--streckkod', 'nej'), /Kontrollera skrivarkön/);
    assert.equal(jobs.length, 1);
    assert.deepEqual(await records(jobs[0]), [{ TEXT: 'A' }, { TEXT: 'B' }, { TEXT: 'C' }]);
});
