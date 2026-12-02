import assert from 'node:assert/strict';
import test from 'node:test';
import {
    assertDymoPrinterConnected,
    NoConnectedDymoPrinterError,
    parseDymoPrinters,
} from '../scripts/dymo-printers.js';

test('requires a connected DYMO printer before printing', async () => {
    const printers = await parseDymoPrinters(
        '<Printers><LabelWriterPrinter><Name>Disconnected</Name><IsConnected>False</IsConnected></LabelWriterPrinter><LabelWriterPrinter><Name>Connected</Name><IsConnected>True</IsConnected></LabelWriterPrinter></Printers>',
    );

    assert.deepEqual(
        printers.map(({ name, isConnected }) => ({ name, isConnected })),
        [
            { name: 'Disconnected', isConnected: false },
            { name: 'Connected', isConnected: true },
        ],
    );
    assert.throws(
        () => assertDymoPrinterConnected(printers.slice(0, 1)),
        NoConnectedDymoPrinterError,
    );
    assert.doesNotThrow(() => assertDymoPrinterConnected(printers));
});
