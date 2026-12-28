### Windows x64

[Ladda ner senaste installeraren för Windows](https://github.com/vavaren/print_label/releases/latest/download/Installera-Print-Label.zip). Packa upp den och kör kommandofilen.

### macOS · Apple Silicon

[Ladda ner senaste portabla appen](https://github.com/vavaren/print_label/releases/latest/download/PrintLabel-osx-arm64-Portable.zip) eller [hämta macOS-installern](https://github.com/vavaren/print_label/releases/latest/download/PrintLabel-osx-arm64-Setup.pkg). Mac-paketet saknar Apple-notarisering.

Standardporten är 63425. Windows-appen har autostart vid inloggning och kan skapa en Chrome-genväg. I DYMO-panelen kan du söka efter skrivare och köra diagnostik. Produktlistan valideras vid import.

### Nytt i v0.1.13

Med `npm run etiketter -- artiklar.xlsx` kan du skriva ut synliga rader från Excel eller läsa en CSV-fil direkt i terminalen. Välj mall, storlek, streckkod och antal kopior. Anpassa radbrytningar med `--format` och spara en bild av första etiketten med `--test`.

[Läs instruktionerna för terminalen](https://github.com/vavaren/print_label/blob/v0.1.13/README.md#skriv-ut-etiketter-från-excel-eller-csv-i-terminalen). Exemplen utgår från en lokal kopia av projektet med Node.js och npm.
