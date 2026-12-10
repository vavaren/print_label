import axios from 'axios';
import querystring from 'querystring';
import express from 'express';
import cors from 'cors';
import https from 'https';
import path from 'path';
import { fileURLToPath } from 'url';
import { parseHTMLToXML } from './scripts/parse-html-to-xml.js';
import { readLabelFile } from './scripts/read-label-file.js';
import {
    assertDymoPrinterConnected,
    NoConnectedDymoPrinterError,
    parseDymoPrinters,
} from './scripts/dymo-printers.js';
import fs from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const envFilePath = process.env.PRINT_LABEL_ENV_FILE || path.join(__dirname, '.env');
if (fs.existsSync(envFilePath)) {
    process.loadEnvFile(envFilePath);
}

const app = express();
app.use(cors());
app.use(express.json());
const host = process.env.HOST || '0.0.0.0';
const port = Number(process.env.PORT || 63425);

const DEFAULT_ENDPOINT =
    process.env.DYMO_ENDPOINT || 'https://127.0.0.1:41951';
const DEFAULT_TIMEOUT_MS = 3000;
const DEFAULT_RETRIES = 1;
const PRINTERS = {
    liten: process.env.DYMO_PRINTER_SMALL || 'DYMO Etikett 1',
    stor: process.env.DYMO_PRINTER_LARGE || 'DYMO Etikett 2',
};
const configuredRoutes = process.env.DYMO_ROUTES
    ? new Map(JSON.parse(process.env.DYMO_ROUTES).map((route) => [route.alias, route]))
    : null;

app.get('/printer-aliases', (_req, res) => {
    res.json(configuredRoutes ? [...configuredRoutes.keys()] : ['stor', 'liten']);
});

app.get('/Visma-artiklar-03012025.xlsx', (req, res) => {
    const productListPath =
        process.env.PRODUCT_LIST_PATH ||
        path.join(__dirname, 'public', 'Visma-artiklar-03012025.xlsx');
    res.sendFile(path.resolve(productListPath));
});
app.use(express.static(path.join(__dirname, './public')));

function resolveRoute(reqData) {
    const configured = configuredRoutes?.get(reqData.label_size);
    if (configuredRoutes && !configured) {
        throw new Error('Välj ett konfigurerat skrivaralias.');
    }
    const size = (configured?.size ?? reqData.label_size) === 'stor' ? 'stor' : 'liten';

    return {
        size,
        endpoint: DEFAULT_ENDPOINT,
        timeoutMs: DEFAULT_TIMEOUT_MS,
        retries: DEFAULT_RETRIES,
        printerName: configured?.printer ?? PRINTERS[size],
        templatePrefix: 'legacy',
    };
}

function resolveLabelTemplatePath(route, labelSize, ifBarcode) {
    const routePath = path.join(
        __dirname,
        'labels',
        route.templatePrefix,
        `${labelSize}-${ifBarcode}.label`,
    );
    if (fs.existsSync(routePath)) {
        return routePath;
    }

    return path.join(__dirname, 'labels', `${labelSize}-${ifBarcode}.label`);
}

async function fetchDymoStatus(endpoint, timeoutMs = 1500) {
    const agent = new https.Agent({ rejectUnauthorized: false });
    const response = await axios.get(
        `${endpoint}/DYMO/DLS/Printing/StatusConnected`,
        {
            httpsAgent: agent,
            timeout: timeoutMs,
        },
    );
    return response.data;
}

async function fetchDymoPrinters(endpoint, timeoutMs = 1500) {
    const agent = new https.Agent({ rejectUnauthorized: false });
    const response = await axios.get(
        `${endpoint}/DYMO/DLS/Printing/GetPrinters`,
        {
            httpsAgent: agent,
            timeout: timeoutMs,
        },
    );

    const printers = await parseDymoPrinters(response.data);
    return {
        raw: response.data,
        printers,
        names: [...new Set(printers.map(({ name }) => name))],
        connectedNames: printers
            .filter(({ isConnected }) => isConnected)
            .map(({ name }) => name),
    };
}

async function collectPrinterDebug() {
    const result = {
        endpoint: DEFAULT_ENDPOINT,
        reachable: false,
        statusConnected: null,
        printers: [],
        connectedPrinters: [],
        rawPrintersResponse: null,
        error: null,
    };

    try {
        result.statusConnected = await fetchDymoStatus(
            DEFAULT_ENDPOINT,
            DEFAULT_TIMEOUT_MS,
        );
        result.reachable = true;

        const printerInfo = await fetchDymoPrinters(
            DEFAULT_ENDPOINT,
            DEFAULT_TIMEOUT_MS,
        );
        result.printers = printerInfo.names;
        result.connectedPrinters = printerInfo.connectedNames;
        result.rawPrintersResponse = printerInfo.raw;
        return result;
    } catch (error) {
        result.error = error.message;
        return result;
    }
}

async function labelStringManipulation(
    route,
    label_size,
    if_barcode,
    text,
    alignment,
    barcode,
) {
    const filePath = resolveLabelTemplatePath(route, label_size, if_barcode);
    return await readLabelFile(filePath, text, alignment, barcode);
}

async function sendPrintOperation(route, operation, payload) {
    const agent = new https.Agent({
        rejectUnauthorized: false,
    });

    const response = await axios.post(
        `${route.endpoint}/DYMO/DLS/Printing/${operation}`,
        payload,
        {
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
            },
            httpsAgent: agent,
            timeout: route.timeoutMs,
            validateStatus: () => true,
        },
    );
    if (response.status < 200 || response.status >= 300) {
        const detail = (typeof response.data === 'string'
            ? response.data
            : JSON.stringify(response.data) ?? '').replace(/\s+/g, ' ').trim().slice(0, 500);
        throw new Error(`DYMO ${operation} (${route.printerName}), HTTP ${response.status}${detail ? ` – ${detail}` : ''}`);
    }
    return response.data;
}

async function sendWithRetries(route, operation, payload) {
    const attempts = Math.max(1, Number(route.retries || 1));
    let lastError = null;

    for (let i = 0; i < attempts; i += 1) {
        try {
            return await sendPrintOperation(route, operation, payload);
        } catch (error) {
            lastError = error;
        }
    }

    throw lastError || new Error('Print operation failed');
}

async function previewLabel(reqData, payloadBuilder) {
    const route = resolveRoute(reqData);
    const payload = payloadBuilder();
    const labelXml = await labelStringManipulation(
        route,
        route.size,
        reqData.if_barcode,
        payload.xml,
        payload.alignment,
        reqData.barcode,
    );

    const label = `printerName=&renderParamsXml=&labelXml=${encodeURIComponent(labelXml)}&labelSetXml=`;

    return sendWithRetries(route, 'RenderLabel', label);
}

async function printLabel(reqData, payloadBuilder) {
    const route = resolveRoute(reqData);
    const printerInfo = await fetchDymoPrinters(
        route.endpoint,
        route.timeoutMs,
    );
    assertDymoPrinterConnected(printerInfo.printers);
    if (!printerInfo.connectedNames.includes(route.printerName)) {
        throw new Error(`Den valda skrivaren är inte ansluten: ${route.printerName}`);
    }

    const payload = payloadBuilder();
    const copies = reqData.copies || 1;
    const labelXml = await labelStringManipulation(
        route,
        route.size,
        reqData.if_barcode,
        payload.xml,
        payload.alignment,
        reqData.barcode,
    );

    const printParamsXml = `<LabelWriterPrintParams><Copies>${copies}</Copies><PrintQuality>Text</PrintQuality></LabelWriterPrintParams>`;
    const info = {
        printerName: route.printerName,
        printParamsXml,
        labelXml,
        labelSetXml: '',
    };

    const formattedData = querystring.stringify(info);
    try {
        return await sendWithRetries(route, 'PrintLabel', formattedData);
    } catch (error) {
        const template = path.basename(resolveLabelTemplatePath(route, route.size, reqData.if_barcode));
        const media = labelXml.match(/<Id>([^<]+)<\/Id>/)?.[1] ?? 'okänt';
        const barcode = reqData.if_barcode === 'true'
            ? `Ean13 (${String(reqData.barcode ?? '').length} tecken angivna)`
            : 'av';
        const details = [
            error.message,
            `Alias: ${reqData.label_size} | Skrivare: ${route.printerName}`,
            `DYMO-tjänst: ${route.endpoint}`,
            `Mall: ${template} | Media-ID: ${media}`,
            `Kopior: ${copies} | Streckkod: ${barcode}`,
        ].join('\n');
        console.error(details);
        throw new Error(details, { cause: error });
    }
}

function buildClassicPayload(reqData) {
    const result = parseHTMLToXML(reqData.text || '');
    return {
        xml: result.xml,
        alignment: result.alignment,
    };
}

app.get('/print', async (req, res) => {
    try {
        await printLabel(req.query, () => buildClassicPayload(req.query));
        res.sendStatus(200);
    } catch (error) {
        if (error instanceof NoConnectedDymoPrinterError) {
            res.status(503).send(error.message);
            return;
        }
        res.status(500).type('text').send(error.message);
    }
});

app.get('/preview', async (req, res) => {
    try {
        const label = await previewLabel(req.query, () =>
            buildClassicPayload(req.query),
        );
        res.send(label);
    } catch (error) {
        res.status(500).type('text').send(error.message);
    }
});

app.get('/diagnostics/printers', async (req, res) => {
    try {
        res.json(await collectPrinterDebug());
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

async function diagnoseLabels({ endpoint, routes }) {
    const payload = buildClassicPayload({ text: '<p>Print Label diagnostik</p>' });
    for (const { alias, printer, size } of routes) {
        const route = {
            endpoint: endpoint.replace(/\/$/, ''),
            printerName: printer,
            timeoutMs: DEFAULT_TIMEOUT_MS,
            templatePrefix: 'legacy',
        };
        for (const withBarcode of ['false', 'true']) {
            const template = resolveLabelTemplatePath(route, size, withBarcode);
            const context = `${alias} → ${printer} · ${path.basename(template)}`;
            let labelXml;
            try {
                labelXml = await labelStringManipulation(route, size, withBarcode, payload.xml,
                    payload.alignment, '123456789012');
            } catch (error) {
                console.log(`${context}: mallfel – ${error.message}`);
                continue;
            }
            const media = labelXml.match(/<Id>([^<]+)<\/Id>/)?.[1];
            try {
                const image = await renderDiagnosticLabel(route, labelXml, printer);
                if (!image) throw new Error('DYMO returnerade en tom förhandsvisning.');
                console.log(`${context}: XML och förhandsvisning OK${media ? ` (${media})` : ''}`);
            } catch (error) {
                console.log(`${context}: XML OK${media ? ` (${media})` : ''}, förhandsvisning misslyckades – ${error.message}`);
                await compareDiagnosticRenders(route, template, labelXml);
            }
        }
    }
}

function renderDiagnosticLabel(route, labelXml, printerName) {
    const payload = querystring.stringify({
        printerName, labelXml, renderParamsXml: '', labelSetXml: '',
    });
    return sendPrintOperation({ ...route, printerName: printerName || 'utan vald skrivare' },
        'RenderLabel', payload);
}

async function compareDiagnosticRenders(route, template, labelXml) {
    // XML is embedded in a form field here, so a file BOM becomes a literal character.
    const readOriginal = () => fs.readFileSync(template, 'utf8').replace(/^\uFEFF/, '');
    const cases = [
        ['Genererad XML utan vald skrivare', () => labelXml, ''],
        ['Originalmall utan BOM med vald skrivare', readOriginal, route.printerName],
        ['Originalmall utan BOM utan vald skrivare', readOriginal, ''],
    ];
    if (!/<DieCutLabel\b[^>]*\bMediaType=/.test(labelXml)) {
        cases.push(['Genererad XML med MediaType=Default utan vald skrivare',
            () => labelXml.replace(/<DieCutLabel\b/, '<DieCutLabel MediaType="Default"'), '']);
    }
    const results = await Promise.all(cases.map(async ([name, readXml, printerName]) => {
        try {
            const image = await renderDiagnosticLabel(route, readXml(), printerName);
            return `${name}: ${image ? 'OK' : 'tomt svar'}`;
        } catch (error) {
            return `${name}: ${error.message}`;
        }
    }));
    for (const result of results) console.log(`  ${result}`);
}

if (process.argv[2] === '--diagnose-labels') {
    await diagnoseLabels(JSON.parse(fs.readFileSync(0, 'utf8')));
} else {
    app.listen(port, host, () => {
        console.log(`Server listening at http://${host}:${port}`);
        console.log(`DYMO endpoint: ${DEFAULT_ENDPOINT}`);
    });
}
