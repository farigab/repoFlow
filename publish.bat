@echo off
cd /d "%~dp0"

REM Publish only the artifact that passed the full verification pipeline.
call npm run verify || exit /b 1
call npx --no-install vsce publish --packagePath out-test/repoflow.vsix
