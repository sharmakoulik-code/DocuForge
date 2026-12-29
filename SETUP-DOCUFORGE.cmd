@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\setup-docuforge.ps1"
set "RESULT=%ERRORLEVEL%"
echo.
if "%RESULT%"=="0" (
  echo Setup completed. Double-click START-DOCUFORGE.cmd to open the studio.
) else (
  echo Setup failed. Run DIAGNOSE-DOCUFORGE.cmd and review the messages above.
)
pause
exit /b %RESULT%
