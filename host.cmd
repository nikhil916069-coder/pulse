@echo off
rem Starts Pulse on the internet (Cloudflare tunnel). Double-click this, or run host.cmd in a terminal.
rem Runs host.ps1 for this one window only; it does not change Windows' script settings.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0host.ps1" %*
