@echo off
python -X utf8 -B "%~dp0review_server.py" %*
if errorlevel 1 pause
