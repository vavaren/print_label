# Print Label

A React and Tailwind label-printing app with an AG Grid Community article table.

## Requirements

- Git
- Node.js `^20.19.0` or `>=22.12.0`
- DYMO Connect (or the DYMO service used by your printer) on the computer that sends print jobs

## Clone, install, and start

Run these commands in Terminal:

```sh
git clone https://github.com/vavaren/print_label.git
cd print_label
```

Create your local settings file:

- macOS/Linux: `cp .env.example .env`
- Windows PowerShell: `Copy-Item .env.example .env`

Then install and start:

```sh
npm ci
npm start
```

On Windows, run `start-server.bat` from File Explorer or Command Prompt. On
macOS or Linux, run `./start-server.sh`.

Edit `.env` before starting if you need to change the printer names or network
settings. The file is local and ignored by Git.

`npm start` builds the frontend and starts the web server on port `55000`. Keep
the terminal open while the app is running. On the same computer, open
<http://127.0.0.1:55000/>.

## Access from another device on your private network

The server binds to `0.0.0.0` by default, so it listens on the computer's
network interfaces. `0.0.0.0` is a bind address, not an address to enter in a
browser. `127.0.0.1` is loopback-only and is only reachable from the same
computer.

Find the server computer's private IPv4 address:

- **Windows:** Run `ipconfig` in PowerShell or Command Prompt. Under the active
  Wi-Fi or Ethernet adapter, use its **IPv4 Address** (not the Default Gateway).
- **macOS:** Run `ipconfig getifaddr en0` in Terminal for Wi-Fi.
- **Linux:** Run `hostname -I` and use the address for the active private
  network interface.

On macOS, you can also get the local network name:

```sh
scutil --get LocalHostName
```

Then open `http://<IPv4-address>:55000/` from another device on the same
private network. On macOS, you can also try
`http://<LocalHostName>.local:55000/` if the other device supports local
network name discovery. If the computer's address changes, use a DHCP
reservation in the router.

On Windows, allow incoming TCP traffic on port `55000` for the **Private**
network profile in Windows Defender Firewall. Do not expose this service
directly to the public internet.

Change `HOST` or `PORT` in `.env` to configure the bind address or port. The
default port is `55000`. Set `HOST=<computer-private-IP>` to listen only on one
interface. Clients still open the computer's private IP or network name,
followed by the configured port. Do not set `HOST=127.0.0.1` if other devices
need access.

## DYMO service and printer names

The recommended setup is to run this Node server on the computer that has
DYMO Connect and the printer. The browser can be on another private-network
device; the Node server talks to DYMO locally. In that setup, keep
`DYMO_ENDPOINT` at its default, `https://127.0.0.1:41951`. This is the DYMO
service address, not the web app's network address.

To see the DYMO service and printer names, start the app and open
`http://127.0.0.1:55000/diagnostics/printers` on the server computer. Check
`reachable`, `printers`, and `connectedPrinters`. Set the printer names to the
exact names reported by DYMO:

- `DYMO_PRINTER_SMALL`: printer used for the **Liten** label option
- `DYMO_PRINTER_LARGE`: printer used for the **Stor** label option

The defaults are `DYMO Etikett 1` and `DYMO Etikett 2`. Set
`DYMO_PRINTER_SMALL` and `DYMO_PRINTER_LARGE` in `.env` to the exact names
reported by DYMO. Keep the quotes around names containing spaces. Change
`DYMO_ENDPOINT` there only if the DYMO service is on a different computer.

If DYMO Connect runs on a different computer, `DYMO_ENDPOINT` must use that
computer's private IP or network name and DYMO's port (normally `41951`). The
DYMO service must also be configured to accept connections on the network, and
its firewall must allow the connection. Merely changing `DYMO_ENDPOINT` will
not make a loopback-only DYMO service reachable. Prefer running the Node server
beside DYMO Connect instead.

## Replace the article spreadsheet

The app loads the first worksheet from
`public/Visma-artiklar-03012025.xlsx`. Replace that file while keeping the
filename:

```sh
cp "/path/to/your-spreadsheet.xlsx" public/Visma-artiklar-03012025.xlsx
```

The first row must contain the column headers, including `Artikelnummer`,
`Benämning`, `Streckkod`, and `Artikelgrupp`. Pattern names are discovered from
articles in groups `06xx`, using the text before `metervara` in `Benämning`.
Refresh the browser after replacing the file.

The test suite uses its own copy at
`tests/fixtures/Visma-artiklar-03012025.xlsx`. If you want tests to cover a new
spreadsheet, copy it there too and update the workbook-specific expectations in
`tests/pattern-names.test.js`.

## Development and tests

To run the Vite development server, keep the backend running with `npm start`
and start a second terminal:

```sh
npm run dev
```

Open <http://localhost:5173/> for the Vite development version.

Run the test suite with:

```sh
npm test
```

Label templates are stored in `labels/`. The printer diagnostics endpoint is
`GET /diagnostics/printers`.
