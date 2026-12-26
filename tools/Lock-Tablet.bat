@echo off
setlocal
title Qwick Ads: full lock
set "PKG=com.qwickads.tablet"
set "FIND=%SystemRoot%\System32\find.exe"
set "ADB=%~dp0adb.exe"
if not exist "%ADB%" set "ADB=D:\Android\sdk\platform-tools\adb.exe"
if not exist "%ADB%" for %%A in (adb.exe) do set "ADB=%%~$PATH:A"
if not exist "%ADB%" (
  echo The Android tool "adb" is missing. Get "SDK Platform-Tools" from developer.android.com
  echo and put its files in the same folder as this one.
  goto end
)
echo Before you go on:
echo   1. The tablet has no Google, Samsung or other account: Settings, Accounts.
echo   2. USB debugging is on, and only this one tablet is connected with a cable.
echo      Unlock the tablet and allow this computer when it asks.
echo.
pause
echo Waiting for the tablet...
"%ADB%" wait-for-usb-device
set "APK="
for /f "delims=" %%F in ('dir /b /o:d "%~dp0Qwick-Ads-*.apk" 2^>nul') do set "APK=%~dp0%%F"
if defined APK (
  echo Installing the app. This takes up to a minute...
  "%ADB%" -d install -r "%APK%"
)
"%ADB%" -d shell pm path %PKG% | "%FIND%" "package:" >nul || (echo Qwick Ads is not on this tablet. Put its APK file in this folder and start again. & goto end)
"%ADB%" -d shell dpm set-device-owner %PKG%/.OwnerReceiver
"%ADB%" -d shell dpm list-owners 2>nul | "%FIND%" "%PKG%" >nul && goto locked
"%ADB%" -d shell dumpsys device_policy | "%FIND%" "Device Owner" >nul && "%ADB%" -d shell dumpsys device_policy | "%FIND%" "admin=ComponentInfo{%PKG%" >nul && goto locked
echo.
echo The tablet refused. Usually an account is still on it. These are the accounts:
"%ADB%" -d shell dumpsys account | "%FIND%" "Account {"
echo Remove every one of them, or reset the tablet and skip adding an account. Then start this again.
goto end
:locked
echo Allowing what the app needs...
for %%P in (ACCESS_FINE_LOCATION ACCESS_COARSE_LOCATION POST_NOTIFICATIONS) do "%ADB%" -d shell pm grant %PKG% android.permission.%%P >nul 2>&1
"%ADB%" -d shell appops set %PKG% SYSTEM_ALERT_WINDOW allow >nul 2>&1
"%ADB%" -d shell dumpsys deviceidle whitelist +%PKG% >nul 2>&1
"%ADB%" -d shell am start -n %PKG%/.MainActivity >nul
echo.
echo Done. The full lock is on. It starts as soon as the tablet is connected to the panel and plays ads.
echo USB debugging is switched off now, so nobody can use the cable to get out.
"%ADB%" -d shell settings put global adb_enabled 0 >nul 2>&1
:end
echo.
pause
