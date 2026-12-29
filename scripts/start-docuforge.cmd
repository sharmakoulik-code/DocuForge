@echo off
setlocal
set "ROOT=%~dp0.."
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%ROOT%\scripts\start-docuforge.ps1"
set "RESULT=%ERRORLEVEL%"
if not "%RESULT%"=="0" (
  echo.
  echo DocuForge did not start. Run DIAGNOSE-DOCUFORGE.cmd for details.
  pause
)
exit /b %RESULT%
