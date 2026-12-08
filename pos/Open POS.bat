@echo off
start "" msedge --app=http://localhost:8642 --start-maximized 2>nul || start "" http://localhost:8642
