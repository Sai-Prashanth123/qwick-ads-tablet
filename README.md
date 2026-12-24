# Qwick Ads tablet app

The screen in the cab, for Android tablets and phones, and iPhone and iPad. React Native. It plays the ads planned in the control panel (https://admin.qwickads.com), and works without internet once the ads are on the tablet.

## Put it on a tablet

1. Copy the APK to the tablet and open it. Allow the installation when Android asks.
2. In the panel open **Tablets**, add the tablet, and note the pairing code.
3. In the app type the tablet's name and the code. Choose a PIN. Allow the five permissions.
4. If Android says a setting is restricted: Settings, Apps, Qwick Ads, the three dots at the top, **Allow restricted settings**. Then try again.
5. Some makers (Xiaomi, Oppo, Vivo, Realme) have an extra **Autostart** switch on the app's page in the settings. Turn it on.
6. Restart the tablet once from its power menu and see the ads come up by themselves. Do not skip this: Android saves the permission "Open by itself" late, and a tablet that loses power soon after the setup can forget it.

**Settings on the tablet:** press Back or Home, or hold the top left corner for two seconds, and type the PIN. *Leave the ads* opens the tablet's own home screen for 15 minutes. A forgotten PIN is in the control panel under Tablets.

## What it does

- Looks every 10 seconds whether something changed in the panel (a file of 16 letters), and checks in every few minutes and as soon as the internet is back: battery, position, network, plays.
- Downloads each video once and plays it from the tablet. A broken download carries on where it stopped.
- Deletes ads that were deleted, paused or finished in the panel, and takes them off the screen at once.
- Takes turns between campaigns, so each gets the same number of turns.
- Counts a play only when the ad reaches its end. Plays without internet are kept and sent later, and never counted twice.
- Starts with the tablet. Home, Recents and other apps lead back to the ads within seconds; only the PIN opens the way out.

- Shows the whole ad on any screen, upright or on its side, and opens the next one early so there is no gap.
- Gives each ad its own QR code, placed beside or below the video when there is room. The panel shows which ad and which cab was scanned.
- Opens the whole control panel inside the app (Settings, or "Control panel" on the first screen), with the admin's own login.

A change in the panel reaches the tablets within about 15 seconds, plus the time to download a new video. Three videos load at a time. **Sync now** in the settings does it at once.

Links must open a video file (MP4 works best). A YouTube page or a sharing page is not a video file.

## Build

Needs Node, JDK 17 and the Android SDK (`android/local.properties`: `sdk.dir=...`).

```
npm install
npm run types && npm test
cd android && ./gradlew assembleRelease -PreactNativeArchitectures=armeabi-v7a,arm64-v8a
```

The signing key is **not** in this repository. It is in `../qwick-ads-keys`. Without it no update can be installed over the app already on the tablets.
For an update raise `versionCode` and `versionName` in `android/app/build.gradle`.

## iPhone and iPad

`ios/` builds and starts on the simulators (`gh workflow run check.yml`). A real device needs an Apple Developer account. Apple does not let an app start with the device or come back by itself: use Guided Access. Video links must start with https there.

## Code

`src/core` is the logic, without any Android or screen code, and has the tests. `src/ui` is the screens. `android/.../KeepAliveService.kt` keeps it running, `QwickModule.kt` does downloads, files and permissions.

## Passenger lock

- **Basic**, on every Android tablet: allow *Open by itself* and *Home button* during setup. Passengers who try to leave get the PIN pad.
- **Full**, once per tablet with a computer: `tools/Lock-Tablet.bat` makes the app the tablet's device owner (`adb shell dpm set-device-owner com.qwickads.tablet/.OwnerReceiver`). Android then blocks Home, Recents, the bars, the lock screen and all other apps, also after a restart. The tablet must have no accounts when you do this. The PIN opens the settings, and *Remove the full lock* there gives the role back. While the lock is on, the app cannot be removed from the tablet.
- **iPad:** apps may not lock an iPad. Switch on Guided Access by hand: Settings, Accessibility, Guided Access.
