# Print Label

A React and Tailwind label-printing app with an AG Grid Community article table.

## Skriv ut etiketter från Excel eller CSV i terminalen

Kör `npm ci` i projektmappen första gången med Node.js och npm installerade.
Skriptet körs fristående från webbappen och använder DYMO Connect vid utskrift.

```sh
npm run etiketter -- "Mina artiklar.xlsx"
```

Välj liten eller stor etikett, streckkod, mall, antal kopior per rad och
skrivare. Tryck Enter för att acceptera ett förval. Kontrollera antalet
etiketter och svara `ja` för att skicka hela listan.

Skriptet hoppar över rader som är sparade som dolda i XLSX, även genom
filtrering. Spara filen efter filtrering och kontrollera antalet med `--test`.
CSV saknar information om dolda rader.

Använd första kalkylbladet i XLSX eller en UTF-8-kodad CSV med komma eller
semikolon. Lägg rubrikerna på första raden. Exempel på CSV

```csv
Benämning;Streckkod
Blå handduk;0123456789012
Vit handduk;1234567890128
```

Spara streckkoder som text i Excel för att behålla inledande nollor.
Standardmallarna använder EAN-13. Ange 12 siffror eller 13 med giltig
kontrollsiffra. DYMO lägger själv till kontrollsiffran. Utan streckkod
räcker kolumnen Benämning. Tomma rader hoppas över och dubbletter skrivs ut
i filordning. Skriptet skickar hela listan till DYMO som ett enda utskriftsjobb.
Fel i en artikel stoppar körningen innan jobbet skickas. Vid kommunikationsfel
kontrollerar du skrivarkön innan du försöker igen för att undvika dubbletter.

```sh
# Kontrollera hela filen och spara första etiketten som artiklar.preview.png
npm run etiketter -- artiklar.csv --storlek stor --streckkod ja --test

# Skicka direkt utan bekräftelse
npm run etiketter -- artiklar.xlsx --storlek liten --streckkod nej --kopior 2 --skriv-ut
```

`--test` använder DYMO Connects `RenderLabel` för den första synliga artikeln
efter formatering. Bilden sparas bredvid indatafilen och ersätts vid nästa
lyckade test med samma filnamn. Ingen utskrift skickas. Om DYMO inte svarar
visas ett fel och en eventuell tidigare bild ligger kvar.

Med `--test` och `--skriv-ut` är förvalen liten etikett, streckkod och en
kopia. Ange `--mall "min.label"` för en egen DYMO DieCutLabel med ett
textfält och högst ett streckkodsfält. Benämningen ersätter hela texten
med första textdelens formatering. En egen mall bestämmer pappersformatet.
Storleken väljer då bara standardskrivare. Skriptet läser `DYMO_ENDPOINT`,
`DYMO_PRINTER_SMALL` och `DYMO_PRINTER_LARGE` från miljön eller `.env`.
Du kan ange exakt skrivarnamn med `--skrivare "DYMO Etikett 1"`.

### Radbrytningar på etiketten

Ange `nm,` vid frågan om radbrytning och tryck Enter vid frågan om ersättning.
För Lingarn väljer följande kommando en stor etikett med streckkod och
radbrytning efter `nm,` eller `Nm,`. Terminalen visar upp till tre ändrade
benämningar och DYMO sparar den första etiketten som `Lingarn-0100.preview.png`
bredvid Excel-filen.

```sh
npm run etiketter -- outputs/lingarn-0100/Lingarn-0100.xlsx --storlek stor --streckkod ja --format 'nm,' --test 
```

Kommat blir kvar på första raden och nästa rad börjar utan extra mellanslag.
`--format` tar ett JavaScript-regex utan omgivande snedstreck och söker efter
alla träffar oavsett stora och små bokstäver. För att även ta bort kommat,
använd `--format '(nm),\s*' --ersatt '$1//'`. I ersättningen står `$1` för
första gruppen och `//` för radbrytning. Bara etikettens benämning ändras.

## Installerad Windows-app

Windows-appen levereras som en fryst x64-applikation med medföljande Node.js,
skrivbordsstyrning och Velopack-uppdateringar. Användaren behöver därför inte
installera Node.js separat.

Den rekommenderade distributionen är `Installera-Print-Label.zip` från det
repot `vavaren/print_label`. Kommandofilen frågar först efter
lyssningsadress och port, sparar inställningarna i
`%LOCALAPPDATA%\PrintLabel\.env` och hämtar därefter senaste
Setup-filen. Om Setup-filen körs direkt kan samma inställningar göras i
skrivbordsappen innan servern startas.

Skrivbordsappen kan:

- starta och stoppa webbservern som en separat process;
- ändra host, port, DYMO-adress och skrivarnamn;
- kopiera in och aktivera en ny produktlista;
- öppna webbappen och den lokala datamappen;
- söka efter och installera Velopack-uppdateringar.

Lokala inställningar, produktlistan och `server.log` ligger utanför
installationskatalogen och överlever uppdateringar.

I Windows-rutan kan du slå på **Starta servern vid inloggning** för ditt
Windows-konto. Print Label öppnas vid inloggning och startar servern.
Fönstret visar serverns PID. Om en tidigare Print Label-server redan använder
porten visar appen dess PID och erbjuder att stoppa den.
Avmarkera rutan för att stänga av autostarten vid kommande inloggningar.
**Skapa Chrome-genväg** sparar inställningarna och lägger en genväg på
skrivbordet. Skapa genvägen igen om du ändrar adress eller port.

### Bygg och publicera

Vid taggar som `v1.2.3` bygger `.github/workflows/installers.yml` för
Windows x64 och macOS på Apple Silicon. Setup-filer, Mac-versionens portabla
app och Velopacks uppdateringsfiler publiceras på GitHub Releases i samma repo.

För en manuell Windows-build:

```powershell
python -m pip install -r packaging/requirements.txt
dotnet tool install --global vpk --version 1.2.161
python packaging/build_installer.py 0.1.0
```

### Lokalt test på macOS

På Apple Silicon kan du bygga ett lokalt Velopack-paket. Använd Python med
Tkinter och ange sökvägen till den officiella arm64-binären från Node.js.

```sh
python packaging/build_installer.py 0.1.0 --node /sökväg/till/bin/node --output installers/macos-arm64
```

Öppna Setup-paketet i Finder. Host och port anges i skrivbordsappen innan du
startar servern. Inställningar och logg ligger i
`~/Library/Application Support/PrintLabel`. Mac-paketen saknar Apple-notarisering.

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

`npm start` builds the frontend and starts the web server on port `63425`. Keep
the terminal open while the app is running. On the same computer, open
<http://127.0.0.1:63425/>.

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

Then open `http://<IPv4-address>:63425/` from another device on the same
private network. On macOS, you can also try
`http://<LocalHostName>.local:63425/` if the other device supports local
network name discovery. If the computer's address changes, use a DHCP
reservation in the router.

On Windows, allow incoming TCP traffic on port `63425` for the **Private**
network profile in Windows Defender Firewall. Do not expose this service
directly to the public internet.

Change `HOST` or `PORT` in `.env` to configure the bind address or port. The
default port is `63425`. Set `HOST=<computer-private-IP>` to listen only on one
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
`http://127.0.0.1:63425/diagnostics/printers` on the server computer. Check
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
