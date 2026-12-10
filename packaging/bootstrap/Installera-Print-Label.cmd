@echo off
setlocal EnableExtensions
set "platform=%PROCESSOR_ARCHITEW6432%"
if not defined platform set "platform=%PROCESSOR_ARCHITECTURE%"
if /i not "%platform%"=="AMD64" (
    echo Denna installerare kraver Windows x64.
    pause
    exit /b 1
)

set "data=%LOCALAPPDATA%\PrintLabel"
if exist "%data%\.env" goto download
set /p "host=Lyssningsadress [0.0.0.0]: "
if not defined host set "host=0.0.0.0"
set /p "port=HTTP-port [63425]: "
if not defined port set "port=63425"
for /f "delims=0123456789" %%A in ("%port%") do (
    echo Porten far bara innehalla siffror.
    pause
    exit /b 1
)

if not exist "%data%" mkdir "%data%" || exit /b 1
(
    echo HOST="%host%"
    echo PORT="%port%"
    echo DYMO_ENDPOINT="https://127.0.0.1:41951"
    echo DYMO_PRINTER_SMALL="DYMO Etikett 1"
    echo DYMO_PRINTER_LARGE="DYMO Etikett 2"
    echo PRODUCT_LIST_PATH=""
    echo UPDATE_URL=""
) > "%data%\.env"

:download
set "folder=%TEMP%\print-label-install-%RANDOM%-%RANDOM%"
mkdir "%folder%" || exit /b 1
set "package=PrintLabel-win-x64-Setup.exe"
set "url=https://github.com/vavaren/print_label/releases/latest/download/%package%"
curl.exe --fail --location --proto "=https" --proto-redir "=https" --retry 2 --output "%folder%\%package%" "%url%"
if errorlevel 1 (
    echo Hamta senaste installationen misslyckades.
    pause
    exit /b 1
)
start /wait "" "%folder%\%package%"
set "result=%ERRORLEVEL%"
del "%folder%\%package%"
rmdir "%folder%"
exit /b %result%
