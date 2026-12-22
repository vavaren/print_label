import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AgGridReact } from 'ag-grid-react';
import {
    ClientSideRowModelModule,
    ColumnApiModule,
    ColumnAutoSizeModule,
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
    ColumnApiModule,
    ColumnAutoSizeModule,
    RowSelectionModule,
    TextFilterModule,
    TooltipModule,
]);

const COLUMN_WIDTHS_STORAGE_KEY = 'print-label.column-widths';

function getHeaderIndex(headers, name) {
    return headers.findIndex((header) => String(header).trim() === name);
}

function getSavedColumnWidths() {
    const savedWidths = window.localStorage.getItem(COLUMN_WIDTHS_STORAGE_KEY);
    if (!savedWidths) {
        return {};
    }

    try {
        const parsedWidths = JSON.parse(savedWidths);
        if (
            !parsedWidths ||
            typeof parsedWidths !== 'object' ||
            Array.isArray(parsedWidths)
        ) {
            throw new TypeError('Saved column widths must be an object');
        }

        return Object.fromEntries(
            Object.entries(parsedWidths).filter(
                ([columnId, width]) =>
                    /^column_\d+$/.test(columnId) &&
                    Number.isFinite(width) &&
                    width > 0,
            ),
        );
    } catch (error) {
        console.warn(
            'Could not parse saved column widths; using auto-sized widths.',
            error,
        );
        return {};
    }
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

function getLabelText(html) {
    return new DOMParser()
        .parseFromString(html, 'text/html')
        .body.textContent.trim();
}

function App() {
    const [printerAliases, setPrinterAliases] = useState(['stor', 'liten']);
    const [headers, setHeaders] = useState([]);
    const [rows, setRows] = useState([]);
    const [loadError, setLoadError] = useState('');
    const [articleRegisterLoaded, setArticleRegisterLoaded] = useState(false);
    const [status, setStatus] = useState('');
    const [statusIsError, setStatusIsError] = useState(false);
    const [printing, setPrinting] = useState(false);
    const [printOutcome, setPrintOutcome] = useState('');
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
    const initialColumnSizingDoneRef = useRef(false);
    const printOutcomeTimeoutRef = useRef(null);

    const updateForm = useCallback((key, value) => {
        setForm((current) => ({ ...current, [key]: value }));
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        fetch('/printer-aliases', { signal: controller.signal })
            .then((response) => response.ok ? response.json() : null)
            .then((aliases) => {
                if (!Array.isArray(aliases)) return;
                setPrinterAliases(aliases);
                setForm((current) => aliases.includes(current.size)
                    ? current
                    : { ...current, size: aliases[0] ?? '' });
            })
            .catch((error) => {
                if (error.name !== 'AbortError') console.warn('Kunde inte läsa skrivaralias.', error);
            });
        return () => controller.abort();
    }, []);

    const showStatus = useCallback((message, isError = false) => {
        setStatus(message);
        setStatusIsError(isError);
    }, []);

    const showPrintOutcome = useCallback((outcome) => {
        clearTimeout(printOutcomeTimeoutRef.current);
        setPrintOutcome(outcome);
        printOutcomeTimeoutRef.current = setTimeout(
            () => setPrintOutcome(''),
            2000,
        );
    }, []);

    useEffect(
        () => () => clearTimeout(printOutcomeTimeoutRef.current),
        [],
    );

    const gridRows = useMemo(() => toGridRows(rows, headers), [headers, rows]);
    const patternNames = useMemo(
        () => getPatternNames(headers, rows),
        [headers, rows],
    );
    const hasLabelContent = Boolean(
        getLabelText(form.editorHtml) || form.barcode.trim(),
    );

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
                minWidth: 80,
                filter: 'agTextColumnFilter',
                tooltipField: `column_${index}`,
            })),
        ],
        [headers],
    );
    const defaultColDef = useMemo(
        () => ({
            minWidth: 80,
            resizable: true,
            sortable: true,
            cellDataType: false,
            floatingFilter: true,
            suppressFloatingFilterButton: true,
        }),
        [],
    );

    const handleRowDataUpdated = useCallback(
        ({ api }) => {
            if (
                initialColumnSizingDoneRef.current ||
                rows.length === 0
            ) {
                return;
            }

            initialColumnSizingDoneRef.current = true;
            const columnIds = headers.map((_, index) => `column_${index}`);
            const savedWidths = getSavedColumnWidths();
            const currentColumnIds = new Set(columnIds);
            const savedColumnState = Object.entries(savedWidths)
                .filter(([columnId]) => currentColumnIds.has(columnId))
                .map(([colId, width]) => ({ colId, width }));
            if (savedColumnState.length > 0) {
                const restored = api.applyColumnState({
                    state: savedColumnState,
                    applyOrder: false,
                });
                if (!restored) {
                    console.warn('Some saved grid column widths could not be restored.');
                }
            }

            const autoSizeColumnIds = columnIds.filter(
                (columnId) => !Object.hasOwn(savedWidths, columnId),
            );
            api.autoSizeColumns(autoSizeColumnIds);
        },
        [headers, rows.length],
    );

    const handleColumnResized = useCallback(
        ({ api, finished, source }) => {
            if (!finished || source !== 'uiColumnResized') {
                return;
            }

            const widths = Object.fromEntries(
                api
                    .getColumnState()
                    .filter(({ colId }) => /^column_\d+$/.test(colId))
                    .map(({ colId, width }) => [colId, width]),
            );
            try {
                window.localStorage.setItem(
                    COLUMN_WIDTHS_STORAGE_KEY,
                    JSON.stringify(widths),
                );
            } catch (error) {
                console.error('Could not save grid column widths:', error);
                showStatus(
                    'Kunde inte spara kolumnbredder i webbläsaren.',
                    true,
                );
            }
        },
        [showStatus],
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
                    setArticleRegisterLoaded(true);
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
        quill.formatLine(0, quill.getLength(), 'align', 'center', 'silent');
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
                const quill = quillRef.current;
                quill.setText(name);
                quill.formatLine(0, quill.getLength(), 'align', 'center', 'silent');
                updateForm('editorHtml', quill.root.innerHTML);
            } else {
                updateForm('editorHtml', name);
            }
            updateForm('barcode', barcode ? barcode.slice(0, 12) : '');
        },
        [headers, patternNames, updateForm],
    );

    useEffect(() => {
        if (!hasLabelContent) {
            setPreviewImage('');
            return undefined;
        }

        const controller = new AbortController();
        const timeout = setTimeout(() => {
            fetch(
                `/preview?${new URLSearchParams({
                    text: form.editorHtml,
                    barcode: form.barcode,
                    label_size: form.size,
                    if_barcode: form.ifBarcode,
                })}`,
                { signal: controller.signal },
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
                    if (error.name === 'AbortError') {
                        return;
                    }
                    console.error('Error fetching label preview:', error);
                    showStatus(error.message, true);
                });
        }, 300);
        return () => {
            clearTimeout(timeout);
            controller.abort();
        };
    }, [form, hasLabelContent, showStatus]);

    const handlePrint = useCallback(() => {
        setPrinting(true);
        clearTimeout(printOutcomeTimeoutRef.current);
        setPrintOutcome('');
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
                showPrintOutcome('success');
            })
            .catch((error) => {
                console.error('Error sending print job:', error);
                showStatus(error.message, true);
                showPrintOutcome('error');
            })
            .finally(() => {
                setPrinting(false);
                updateForm('copies', '1');
            });
    }, [form, showPrintOutcome, showStatus, updateForm]);

    const printButtonColor =
        printOutcome === 'success'
            ? 'bg-green-600 hover:bg-green-700'
            : printOutcome === 'error'
              ? 'bg-red-600 hover:bg-red-700'
              : 'bg-slate-800 hover:bg-slate-700';

    return (
        <div className="min-h-full bg-slate-200 text-slate-900">
            <main className="flex min-h-screen flex-col md:flex-row">
                <aside className="w-full flex-shrink-0 overflow-y-auto bg-slate-500 p-5 md:sticky md:top-0 md:h-screen md:w-[30vw] md:p-7">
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
                            className="mb-2 rounded border bg-white p-2 text-center"
                            value={form.size}
                            onChange={(event) => updateForm('size', event.target.value)}
                        >
                            {printerAliases.length === 0 && <option value="">Inga skrivaralias</option>}
                            {printerAliases.map((alias) => <option key={alias} value={alias}>{alias}</option>)}
                        </select>
                        <select
                            id="if-barcode"
                            aria-label="Streckkod på etiketten"
                            className="mb-2 rounded border bg-white p-2 text-center"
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
                        disabled={printing || !hasLabelContent}
                        onClick={handlePrint}
                        className={`mb-2 w-full rounded p-2 text-white ${
                            printing
                                ? 'cursor-wait bg-slate-700'
                                : hasLabelContent
                                  ? printButtonColor
                                  : 'cursor-not-allowed bg-slate-400'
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
                            className={`mb-2 whitespace-pre-wrap break-words text-sm ${
                                statusIsError ? 'text-red-100' : 'text-slate-100'
                            }`}
                        >
                            {status}
                        </p>
                    )}
                </aside>

                <section className="min-w-0 flex-1 overflow-auto p-3 md:h-screen">
                    {loadError && (
                        <p role="alert" className="mb-2 rounded bg-red-100 p-3 text-red-800">
                            {loadError}
                        </p>
                    )}
                    <div className="grid-shell">
                        <AgGridReact
                            theme={themeQuartz}
                            rowData={gridRows}
                            columnDefs={columnDefs}
                            defaultColDef={defaultColDef}
                            rowSelection={{
                                mode: 'singleRow',
                                checkboxes: false,
                                enableClickSelection: true,
                            }}
                            headerHeight={40}
                            floatingFiltersHeight={34}
                            rowHeight={36}
                            suppressColumnVirtualisation
                            getRowId={({ data }) => data.id}
                            onRowDoubleClicked={({ data }) => applyRowToForm(data)}
                            onRowDataUpdated={handleRowDataUpdated}
                            onColumnResized={handleColumnResized}
                            overlayNoRowsTemplate={
                                loadError
                                    ? `<span class="ag-overlay-no-rows-center">${loadError}</span>`
                                    : articleRegisterLoaded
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

createRoot(document.getElementById('root')).render(<App />);
