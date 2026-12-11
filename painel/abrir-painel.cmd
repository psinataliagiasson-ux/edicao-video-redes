@echo off
rem Abre a mesa de edicao (painel). Se o servidor ainda nao estiver rodando, liga ele numa janela minimizada.
cd /d "%~dp0.."
powershell -NoProfile -Command "try { (Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 http://localhost:4321) | Out-Null; exit 0 } catch { exit 1 }"
if errorlevel 1 (
  start "Mesa de edicao (servidor)" /min node painel\server.mjs
  timeout /t 2 /nobreak >nul
)
start "" http://localhost:4321
