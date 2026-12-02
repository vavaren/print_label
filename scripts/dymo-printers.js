import { parseStringPromise } from 'xml2js';

export class NoConnectedDymoPrinterError extends Error {
    constructor() {
        super('Ingen DYMO-skrivare är ansluten.');
        this.name = 'NoConnectedDymoPrinterError';
    }
}

export async function parseDymoPrinters(rawData) {
    if (typeof rawData !== 'string') {
        throw new TypeError('DYMO printer response must be an XML string.');
    }

    const parsed = await parseStringPromise(rawData);
    const entries = parsed?.Printers?.LabelWriterPrinter ?? [];
    const printers = Array.isArray(entries) ? entries : [entries];

    return printers
        .map((printer) => ({
            name: String(printer.Name?.[0] ?? '').trim(),
            isConnected:
                String(printer.IsConnected?.[0] ?? '')
                    .trim()
                    .toLowerCase() === 'true',
        }))
        .filter(({ name }) => name.length > 0);
}

export function assertDymoPrinterConnected(printers) {
    if (!printers.some(({ isConnected }) => isConnected)) {
        throw new NoConnectedDymoPrinterError();
    }
}
