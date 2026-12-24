@echo off
setlocal
title Qwick Ads: full lock
set "ADB=%~dp0adb.exe"
if not exist "%ADB%" set "ADB=D:\Android\sdk\platform-tools\adb.exe"
if not exist "%ADB%" for %%A in (adb.exe) do set "ADB=%%~$PATH:A"
if not exist "%ADB%" (
  echo The Android tool "adb" is missing. Get "SDK Platform-Tools" from developer.android.com
  echo and put its files in the same folder as this one.
  goto end
)
echo Before you go on:
echo   1. Qwick Ads is installed on the tablet.
echo   2. The tablet has no Google or other account: Settings, Accounts.
echo   3. USB debugging is on, and the tablet is connected with a cable.
echo      Unlock the tablet and allow this computer when it asks.
echo.
pause
"%ADB%" wait-for-usb-device
"%ADB%" -d shell pm path com.qwickads.tablet | find "package:" >nul || (echo Qwick Ads is not installed on this tablet. & goto end)
"%ADB%" -d shell dpm set-device-owner com.qwickads.tablet/.OwnerReceiver
"%ADB%" -d shell dumpsys device_policy | find "com.qwickads.tablet" >nul && (
  "%ADB%" -d shell am start -n com.qwickads.tablet/.MainActivity >nul
  echo.
  echo Done. The full lock is on. Now switch USB debugging off in the tablet's settings.
) || (
  echo.
  echo The tablet refused. Usually an account is still on it. Remove every account, or reset
  echo the tablet and skip adding an account, then start this again.
)
:end
echo.
pause
