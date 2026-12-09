# BIEL Mobile App

Expo (SDK 58) app using [Expo Router](https://docs.expo.dev/router/introduction/) with routes in `src/app/`.

## Prerequisites

- [Node.js](https://nodejs.org/)
- [pnpm](https://pnpm.io/)
- [Android platform tools](https://developer.android.com/tools/releases/platform-tools) (`adb` on your PATH)
- [Android Studio](https://developer.android.com/studio) with the Android SDK and a JDK (to build the app)

## Install dependencies

```bash
pnpm install
```

## Run on Android (USB device)

Use this flow when your phone is connected over USB with USB debugging turned on.

### 1. Check the device is connected

```bash
adb devices
```

The phone should be listed as `device`, not `unauthorized`.

### 2. Build, install and launch the app

```bash
pnpm android:usb
```

This runs `adb reverse tcp:8081 tcp:8081` so the phone can reach Metro on your PC at `localhost:8081`, then
`expo run:android` with `REACT_NATIVE_PACKAGER_HOSTNAME=localhost` so the app opens Metro at `localhost`.

Without these, the app opens Metro at your PC's LAN address (`http://192.168.x.x:8081`). If the phone can't reach that
address, it sits on a white screen for minutes and then shows `Failed to connect to /192.168.x.x:8081`.

### 3. Reload after code changes

- Shake the device → **Reload**, or
- Press `r` in the Metro terminal

## Release build for Google Play

`.github/workflows/android-release.yml` builds a signed `.aab` when a version tag (for example `1.2.0`) is pushed, or
when you run **Android Release (AAB)** from the Actions tab. Download the bundle from the run's artifacts and upload it
in Play Console.

Add these repository secrets first (**Settings → Secrets and variables → Actions**):

| Secret                      | Value                                       |
| --------------------------- | ------------------------------------------- |
| `ANDROID_KEYSTORE_BASE64`   | The upload keystore file, base64-encoded    |
| `ANDROID_KEYSTORE_PASSWORD` | Keystore password                           |
| `ANDROID_KEY_ALIAS`         | Key alias                                   |
| `ANDROID_KEY_PASSWORD`      | Key password                                |

To base64-encode the keystore in PowerShell:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("upload.keystore")) | Set-Clipboard
```

Before each release, bump `expo.version` and `expo.android.versionCode` in `app.json`; Play rejects a `versionCode` it
has already seen, and a tag build fails if the tag doesn't match `expo.version`.
