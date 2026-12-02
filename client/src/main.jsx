import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AgGridReact } from 'ag-grid-react';
import {
    ClientSideRowModelModule,
    ModuleRegistry,
    RowSelectionModule,
    TextFilterModule,
    TooltipModule,
    themeQuartz,
} from 'ag-grid-community';
import { getPatternNames, normalizeLabelName } from './pattern-names.js';
import './styles.css';

ModuleRegistry.registerModules([
    ClientSideRowModelModule,
    RowSelectionModule,
    TextFilterModule,
    TooltipModule,
]);

const SEARCH_COLUMNS = [
    { id: 'search-benamning', label: 'Benämning', header: 'Benämning' },
    {
        id: 'search-artikelnummer',
        label: 'Artikelnummer',
        header: 'Artikelnummer',
    },
    {
        id: 'search-artikelgrupp',
        label: 'Artikelgrupp',
        header: 'Artikelgrupp',
    },
    { id: 'search-kortnamn', label: 'Kortnamn', header: 'Kortnamn' },
    { id: 'search-barcode', label: 'Streckkod', header: 'Streckkod' },
];
function getHeaderIndex(headers, name) {
    return headers.findIndex((header) => String(header).trim() === name);
}

function getCell(row, headers, name) {
    const index = getHeaderIndex(headers, name);
    return index === -1 ? '' : String(row[`column_${index}`] ?? '');
}

function toGridRows(rows, headers) {
    return rows.map((row, rowIndex) => {
        const gridRow = { id: String(rowIndex) };
        headers.forEach((_, columnIndex) => {
            gridRow[`column_${columnIndex}`] = row[columnIndex] ?? '';
        });
        return gridRow;
    });
}

function App() {
    const [headers, setHeaders] = useState([]);
    const [rows, setRows] = useState([]);
    const [loadError, setLoadError] = useState('');
    const [query, setQuery] = useState('');
    const [selectedSearchColumns, setSelectedSearchColumns] = useState({});
    const [barcodeReading, setBarcodeReading] = useState(false);
    const [status, setStatus] = useState('');
    const [statusIsError, setStatusIsError] = useState(false);
    const [printing, setPrinting] = useState(false);
    const [previewImage, setPreviewImage] = useState('');
    const [form, setForm] = useState({
        editorHtml: '<p></p>',
        barcode: '',
        copies: '1',
        size: 'stor',
        ifBarcode: 'true',
    });
    const quillContainerRef = useRef(null);
    const quillRef = useRef(null);
    const barcodeBufferRef = useRef('');
    const barcodeTimeoutRef = useRef(null);

    const updateForm = useCallback((key, value) => {
        setForm((current) => ({ ...current, [key]: value }));
    }, []);

    const showStatus = useCallback((message, isError = false) => {
        setStatus(message);
        setStatusIsError(isError);
    }, []);

    const gridRows = useMemo(() => toGridRows(rows, headers), [headers, rows]);
    const patternNames = useMemo(
        () => getPatternNames(headers, rows),
        [headers, rows],
    );

    const visibleRows = useMemo(() => {
        const normalizedQuery = query.trim().toLocaleLowerCase();
        if (!normalizedQuery) {
            return gridRows;
        }

        const selectedHeaders = SEARCH_COLUMNS.filter(
            ({ id }) => selectedSearchColumns[id],
        ).map(({ header }) => getHeaderIndex(headers, header));
        const columnIndices = selectedHeaders.filter((index) => index !== -1);

        return gridRows.filter((row) => {
            const values =
                columnIndices.length > 0
                    ? columnIndices.map((index) => row[`column_${index}`])
                    : headers.map((_, index) => row[`column_${index}`]);
            return values.some((value) =>
                String(value ?? '')
                    .toLocaleLowerCase()
                    .includes(normalizedQuery),
            );
        });
    }, [gridRows, headers, query, selectedSearchColumns]);

    const columnDefs = useMemo(
        () => [
            {
                headerName: '#',
                colId: 'row-number',
                valueGetter: (params) => (params.node?.rowIndex ?? 0) + 1,
                pinned: 'left',
                lockPosition: true,
                sortable: false,
                filter: false,
                resizable: false,
                width: 58,
                minWidth: 58,
                maxWidth: 58,
            },
            ...headers.map((header, index) => ({
                headerName: String(header || `Kolumn ${index + 1}`),
                field: `column_${index}`,
                minWidth: 130,
                filter: true,
                tooltipField: `column_${index}`,
            })),
        ],
        [headers],
    );
    const defaultColDef = useMemo(
        () => ({
            flex: 1,
            minWidth: 130,
            resizable: true,
            sortable: true,
        }),
        [],
    );

    useEffect(() => {
        let cancelled = false;
        fetch('./Visma-artiklar-03012025.xlsx')
            .then((response) => {
                if (!response.ok) {
                    throw new Error(`Spreadsheet request failed (${response.status})`);
                }
                return response.arrayBuffer();
            })
            .then((arrayBuffer) => {
                if (!window.XLSX) {
                    throw new Error('Spreadsheet reader failed to load');
                }
                const workbook = window.XLSX.read(arrayBuffer, { type: 'array' });
                const firstSheetName = workbook.SheetNames[0];
                if (!firstSheetName) {
                    throw new Error('Spreadsheet does not contain a worksheet');
                }
                const data = window.XLSX.utils.sheet_to_json(
                    workbook.Sheets[firstSheetName],
                    { header: 1, defval: '', raw: false },
                );
                if (!data.length) {
                    throw new Error('Spreadsheet is empty');
                }
                if (!cancelled) {
                    setHeaders(data[0]);
                    setRows(data.slice(1));
                }
            })
            .catch((error) => {
                console.error('Error loading spreadsheet:', error);
                if (!cancelled) {
                    setLoadError('Kunde inte läsa artikelregistret. Kontrollera att Excel-filen finns.');
                }
            });

        return () => {
            cancelled = true;
        };
    }, []);

    useEffect(() => {
        if (!quillContainerRef.current || !window.Quill) {
            return undefined;
        }

        const quill = new window.Quill(quillContainerRef.current, {
            theme: 'snow',
            modules: {
                toolbar: [
                    ['bold', 'italic', 'underline', 'strike'],
                    [{ align: 'center' }],
                ],
            },
            placeholder: 'Namn',
        });
        quill.format('align', 'center');
        quill.on('text-change', () => {
            updateForm('editorHtml', quill.root.innerHTML);
        });
        quillRef.current = quill;

        return () => {
            quillRef.current = null;
        };
    }, [updateForm]);

    const applyRowToForm = useCallback(
        (row) => {
            if (!row) {
                return;
            }
            const name = normalizeLabelName(
                getCell(row, headers, 'Benämning'),
                patternNames,
            );
            const barcode = getCell(row, headers, 'Streckkod');
            if (quillRef.current) {
                quillRef.current.setText(name);
            } else {
                updateForm('editorHtml', name);
            }
            updateForm('barcode', barcode ? barcode.slice(0, 12) : '');
        },
        [headers, patternNames, updateForm],
    );

    const matchScannedBarcode = useCallback(
        (barcodeData) => {
            if (barcodeData.length !== 13) {
                return;
            }
            const normalizedBarcode = barcodeData.slice(0, -1);
            const artnum = normalizedBarcode.slice(-4);
            const artikelnummerIndex = getHeaderIndex(headers, 'Artikelnummer');
            const foundRow = gridRows.find((row) => {
                const artikelnummer = row[`column_${artikelnummerIndex}`];
                return artikelnummerIndex !== -1 &&
                    String(artikelnummer).endsWith(artnum);
            });

            if (!foundRow) {
                console.warn('No matching row found for scanned barcode:', artnum);
                return;
            }

            applyRowToForm(foundRow);
            updateForm('barcode', normalizedBarcode);
            setQuery(normalizedBarcode);
            setSelectedSearchColumns((current) => ({
                ...current,
                'search-barcode': true,
            }));
        },
        [applyRowToForm, gridRows, headers, updateForm],
    );

    useEffect(() => {
        if (!barcodeReading) {
            return undefined;
        }

        const handleKeyDown = (event) => {
            if (event.key.length !== 1) {
                return;
            }
            barcodeBufferRef.current += event.key;
            clearTimeout(barcodeTimeoutRef.current);
            barcodeTimeoutRef.current = setTimeout(() => {
                matchScannedBarcode(barcodeBufferRef.current);
                barcodeBufferRef.current = '';
            }, 50);
        };

        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('keydown', handleKeyDown);
            clearTimeout(barcodeTimeoutRef.current);
            barcodeBufferRef.current = '';
        };
    }, [barcodeReading, matchScannedBarcode]);

    useEffect(() => {
        const timeout = setTimeout(() => {
            fetch(
                `/preview?${new URLSearchParams({
                    text: form.editorHtml,
                    barcode: form.barcode,
                    label_size: form.size,
                    if_barcode: form.ifBarcode,
                })}`,
            )
                .then(async (response) => {
                    if (!response.ok) {
                        const message = await response.text();
                        throw new Error(
                            message || `Preview failed (${response.status})`,
                        );
                    }
                    return response.text();
                })
                .then((base64Image) => {
                    setPreviewImage(`data:image/png;base64,${base64Image}`);
                    showStatus('');
                })
                .catch((error) => {
                    console.error('Error fetching label preview:', error);
                    showStatus(error.message, true);
                });
        }, 300);
        return () => clearTimeout(timeout);
    }, [form, showStatus]);

    const handlePrint = useCallback(() => {
        setPrinting(true);
        showStatus('Skickar utskrift...');
        fetch(
            `/print?${new URLSearchParams({
                text: form.editorHtml,
                barcode: form.barcode,
                label_size: form.size,
                if_barcode: form.ifBarcode,
                copies: form.copies,
            })}`,
        )
            .then(async (response) => {
                if (!response.ok) {
                    const message = await response.text();
                    throw new Error(
                        message || `Print failed (${response.status})`,
                    );
                }
                showStatus('Utskrift skickad.');
            })
            .catch((error) => {
                console.error('Error sending print job:', error);
                showStatus(error.message, true);
            })
            .finally(() => {
                setPrinting(false);
                updateForm('copies', '1');
            });
    }, [form, showStatus, updateForm]);

    return (
        <div className="min-h-full bg-slate-200 text-slate-900">
            <header className="sticky top-0 z-50 border-b border-slate-700 bg-slate-900 px-4 py-3 text-white">
                <h1 className="text-lg font-semibold">Etikettutskrift</h1>
            </header>

            <main className="flex min-h-[calc(100vh-57px)] flex-col md:flex-row">
                <aside className="w-full flex-shrink-0 overflow-y-auto bg-slate-500 p-5 md:sticky md:top-[57px] md:h-[calc(100vh-57px)] md:w-[30vw] md:p-7">
                    <BarcodeToggle
                        enabled={barcodeReading}
                        onChange={setBarcodeReading}
                    />

                    <div
                        id="editor-container"
                        ref={quillContainerRef}
                        className="quill-editor mb-2 rounded bg-white"
                    />

                    <input
                        id="input-barcode"
                        type="text"
                        placeholder="Streckkod"
                        aria-label="Streckkod"
                        className="mb-2 w-full rounded border p-2"
                        value={form.barcode}
                        onChange={(event) =>
                            updateForm('barcode', event.target.value)
                        }
                    />
                    <div className="flex gap-2">
                        <input
                            id="input-copies"
                            type="number"
                            min="1"
                            placeholder="Antal"
                            aria-label="Antal kopior"
                            className="mb-2 min-w-0 flex-1 rounded border p-2"
                            value={form.copies}
                            onChange={(event) => updateForm('copies', event.target.value)}
                        />
                        <select
                            id="input-size"
                            aria-label="Etikettstorlek"
                            className="mb-2 rounded border bg-white p-2"
                            value={form.size}
                            onChange={(event) => updateForm('size', event.target.value)}
                        >
                            <option value="stor">Stor</option>
                            <option value="liten">Liten</option>
                        </select>
                        <select
                            id="if-barcode"
                            aria-label="Streckkod på etiketten"
                            className="mb-2 rounded border bg-white p-2"
                            value={form.ifBarcode}
                            onChange={(event) =>
                                updateForm('ifBarcode', event.target.value)
                            }
                        >
                            <option value="true">Med streckkod</option>
                            <option value="false">Utan streckkod</option>
                        </select>
                    </div>
                    <button
                        id="print-button"
                        type="button"
                        disabled={printing}
                        onClick={handlePrint}
                        className={`mb-2 w-full rounded p-2 text-white ${
                            printing
                                ? 'cursor-wait bg-slate-700'
                                : 'bg-slate-800 hover:bg-slate-700'
                        }`}
                    >
                        {printing ? 'Skickar...' : 'Skriv ut'}
                    </button>
                    {previewImage && (
                        <img
                            id="preview-label"
                            src={previewImage}
                            alt="Förhandsvisning av etikett"
                            className="max-w-full"
                        />
                    )}
                    {status && (
                        <p
                            id="status-text"
                            role="status"
                            className={`mb-2 text-sm ${
                                statusIsError ? 'text-red-100' : 'text-slate-100'
                            }`}
                        >
                            {status}
                        </p>
                    )}
                    <SearchControls
                        query={query}
                        onQueryChange={setQuery}
                        selectedColumns={selectedSearchColumns}
                        onColumnChange={(id, checked) =>
                            setSelectedSearchColumns((current) => ({
                                ...current,
                                [id]: checked,
                            }))
                        }
                    />
                </aside>

                <section className="min-w-0 flex-1 overflow-auto p-3 md:h-[calc(100vh-57px)]">
                    {loadError && (
                        <p role="alert" className="mb-2 rounded bg-red-100 p-3 text-red-800">
                            {loadError}
                        </p>
                    )}
                    <div className="grid-shell">
                        <AgGridReact
                            theme={themeQuartz}
                            rowData={visibleRows}
                            columnDefs={columnDefs}
                            defaultColDef={defaultColDef}
                            rowSelection={{ mode: 'singleRow' }}
                            getRowId={({ data }) => data.id}
                            onRowDoubleClicked={({ data }) => applyRowToForm(data)}
                            overlayNoRowsTemplate={
                                loadError
                                    ? `<span class="ag-overlay-no-rows-center">${loadError}</span>`
                                    : query
                                    ? '<span class="ag-overlay-no-rows-center">Inga resultat</span>'
                                    : '<span class="ag-overlay-no-rows-center">Laddar artikelregister...</span>'
                            }
                            animateRows={false}
                        />
                    </div>
                </section>
            </main>
        </div>
    );
}

function BarcodeToggle({ enabled, onChange }) {
    return (
        <div className="mb-2 inline-flex items-center rounded border border-slate-300 bg-slate-100 px-2 py-1">
            <label
                htmlFor="barcode-reading"
                className="flex cursor-pointer items-center"
            >
                <input
                    type="checkbox"
                    id="barcode-reading"
                    className="sr-only peer"
                    checked={enabled}
                    onChange={(event) => onChange(event.target.checked)}
                />
                <span className="relative mr-2 inline-block h-6 w-10 rounded-full bg-gray-300 transition peer-checked:bg-green-400">
                    <span className="absolute left-1 top-1 h-4 w-4 rounded-full bg-white transition-transform peer-checked:translate-x-4" />
                </span>
                <span className="text-gray-700">Streckkodsläsning</span>
            </label>
        </div>
    );
}

function SearchControls({
    query,
    onQueryChange,
    selectedColumns,
    onColumnChange,
}) {
    return (
        <div id="search-container" className="mb-4 mt-4 rounded bg-slate-200 p-3">
            <input
                id="global-search"
                type="search"
                placeholder="Sök..."
                aria-label="Sök i artikelregistret"
                className="mb-2 w-full rounded border p-2"
                value={query}
                onChange={(event) => onQueryChange(event.target.value)}
            />
            <div className="flex flex-wrap gap-1">
                {SEARCH_COLUMNS.map(({ id, label }) => (
                    <label
                        key={id}
                        htmlFor={id}
                        className="inline-flex cursor-pointer items-center gap-2 rounded bg-white px-2 py-2 text-sm"
                    >
                        <input
                            id={id}
                            type="checkbox"
                            checked={Boolean(selectedColumns[id])}
                            onChange={(event) =>
                                onColumnChange(id, event.target.checked)
                            }
                        />
                        <span>{label}</span>
                    </label>
                ))}
            </div>
        </div>
    );
}

createRoot(document.getElementById('root')).render(<App />);
