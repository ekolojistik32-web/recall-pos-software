@echo off
setlocal EnableDelayedExpansion
set "NO_PAUSE=0"
if /I "%~1"=="--no-pause" set "NO_PAUSE=1"
set "ELECTRON_VERSION=30.5.1"

pushd "%~dp0" >nul

where npm >nul 2>nul
if errorlevel 1 (
  call :fail "npm bulunamadi. Lutfen Node.js kurulumunu kontrol edin."
  goto :end
)

if not exist "node_modules\\.bin\\vite.cmd" (
  echo [0/5] Bagimliliklar eksik gorunuyor. npm install calistiriliyor...
  call npm install
  if errorlevel 1 (
    call :fail "npm install basarisiz."
    goto :end
  )
)

echo [1/5] Web build aliniyor...
call npm run build
if errorlevel 1 (
  call :fail "Build basarisiz."
  goto :end
)

if not exist "dist\index.html" (
  call :fail "dist ciktilari bulunamadi."
  goto :end
)

echo [2/5] Electron paketleyici kontrol ediliyor...
call npx --yes electron-packager --version >nul 2>nul
if errorlevel 1 echo electron-packager ilk calistirmada indirilecek...

echo [3/5] Gecici desktop klasoru hazirlaniyor...
if exist "desktop-runtime" rmdir /s /q "desktop-runtime"
mkdir "desktop-runtime"
mkdir "desktop-runtime\dist"
mkdir "desktop-runtime\electron"

xcopy /e /i /y "dist\*" "desktop-runtime\dist\" >nul
if errorlevel 1 (
  call :fail "dist dosyalari kopyalanamadi."
  goto :end
)

copy /y "electron\main.cjs" "desktop-runtime\electron\main.cjs" >nul
if errorlevel 1 (
  call :fail "electron/main.cjs kopyalanamadi."
  goto :end
)

(
  echo {
  echo   "name": "nalburiye-pos-desktop",
  echo   "version": "1.0.0",
  echo   "main": "electron/main.cjs",
  echo   "author": "KOKUCULAR HIDAVAT^&NALBURIYE"
  echo }
) > "desktop-runtime\package.json"

echo [4/5] Windows exe paketleniyor...
call npx --yes electron-packager desktop-runtime NalburiyePOS --overwrite --platform=win32 --arch=x64 --out=release --prune=false --electron-version=%ELECTRON_VERSION% --app-version=1.0.0 --build-version=1.0.0
if errorlevel 1 (
  call :fail "EXE paketleme basarisiz."
  goto :end
)

echo [5/5] Tamamlandi.
echo Cikti klasoru: release\NalburiyePOS-win32-x64
goto :end

:fail
echo.
echo HATA: %~1
echo.
set "EXIT_CODE=1"
goto :eof

:end
popd >nul
if not defined EXIT_CODE set "EXIT_CODE=0"
if "%NO_PAUSE%"=="0" pause
endlocal & exit /b %EXIT_CODE%