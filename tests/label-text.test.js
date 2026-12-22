import assert from 'node:assert/strict';
import test from 'node:test';
import { parseStringPromise } from 'xml2js';
import { parseHTMLToXML } from '../scripts/parse-html-to-xml.js';
import { readLabelFile } from '../scripts/read-label-file.js';

test('preserves three or more lines in every DYMO label template', async () => {
    const html = '<p>1</p><p>2</p><p>3</p><p>4</p>';
    const { xml, alignment } = parseHTMLToXML(html);

    for (const size of ['liten', 'stor']) {
        for (const barcode of [true, false]) {
            const template = new URL(`../labels/${size}-${barcode}.label`, import.meta.url);
            const label = await readLabelFile(template, xml, alignment, '123456789012');
            const parsed = await parseStringPromise(label);
            const object = parsed.DieCutLabel.ObjectInfo.find(entry => entry.TextObject);
            const runs = object.TextObject[0].StyledText[0].Element;
            assert.equal(runs.length, 1);
            assert.equal(runs[0].String[0]._, '1\n2\n3\n4');
        }
    }
});

test('preserves manual wording, blank lines, spaces and special characters', async () => {
    const html = '<p>Arild handduk 100%</p><p><br></p><p><strong>A</strong> <em>B &amp; C</em></p>';
    const { xml, alignment } = parseHTMLToXML(html);
    const template = new URL('../labels/liten-false.label', import.meta.url);
    const label = await readLabelFile(template, xml, alignment, '');
    const parsed = await parseStringPromise(label);
    const object = parsed.DieCutLabel.ObjectInfo.find(entry => entry.TextObject);
    const runs = object.TextObject[0].StyledText[0].Element;
    assert.equal(runs.map(run => run.String[0]._).join(''), 'Arild handduk 100%\n\nA B & C');
});
