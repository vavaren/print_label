# Print Label

The app has one React and Tailwind interface with an AG Grid Community spreadsheet (MIT-licensed). Double-click an article to fill the label editor and barcode, or enter label content manually.

## Start

1. Install dependencies with `npm install`.
2. Run `npm start` to build the frontend and start the server.
3. Open `http://<server-ip>:63425/`.

For frontend development, start the backend with `npm start`, then run `npm run dev` in a second terminal.

## Tests

Run `npm test`. Pattern-name extraction is tested against the workbook copy in `tests/fixtures/`.

## Printer

The small and large label sizes use the DYMO printers named `DYMO Etikett 1` and `DYMO Etikett 2`. The DYMO service endpoint defaults to `https://127.0.0.1:41951`; override it with the `DYMO_ENDPOINT` environment variable if needed.

## API

- `GET /print` sends a label to the printer.
- `GET /preview` renders a label preview.
- `GET /diagnostics/printers` checks the DYMO service and lists available printers.

Label templates are loaded from `labels/`, with `labels/legacy/` used as a fallback.
