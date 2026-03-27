@echo off
setlocal
set "NO_PAUSE=0"
if /I "%~1"=="--no-pause" set "NO_PAUSE=1"

pushd "%~dp0" >nul

echo [1/3] EXE paketi olusturuluyor...
call build-exe.bat --no-pause
if errorlevel 1 (
  call :fail "EXE paketleme basarisiz."
  goto :end
)

if not exist "release\NalburiyePOS-win32-x64\NalburiyePOS.exe" (
  call :fail "EXE cikti klasoru bulunamadi: release\\NalburiyePOS-win32-x64"
  goto :end
)

echo [2/3] Inno Setup kontrol ediliyor...
set "ISCC_EXE=ISCC"
where ISCC >nul 2>nul
if errorlevel 1 (
  if exist "C:\Program Files (x86)\Inno Setup 6\ISCC.exe" (
    set "ISCC_EXE=C:\Program Files (x86)\Inno Setup 6\ISCC.exe"
  ) else if exist "C:\Program Files\Inno Setup 6\ISCC.exe" (
    set "ISCC_EXE=C:\Program Files\Inno Setup 6\ISCC.exe"
  ) else (
    call :fail "ISCC bulunamadi. Inno Setup kurun: https://jrsoftware.org/isdl.php"
    goto :end
  )
)

echo [3/3] Kurulumlu setup olusturuluyor...
"%ISCC_EXE%" "installer\NalburiyePOS.iss"
if errorlevel 1 (
  call :fail "Setup olusturma basarisiz."
  goto :end
)

echo Tamamlandi: release\NalburiyePOS-Setup.exe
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