@echo off
rem Atajo para PowerShell/CMD: usa el bash de Git, no el de WSL
"%ProgramFiles%\Git\bin\bash.exe" "%~dp0deploy.sh" %*
