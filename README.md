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

Signing credentials live in 1Password and are read by a service account:

1. In 1Password, create a vault `biel-ci` with an item `android-upload-key` holding:
   - the keystore attached as a file named `upload.keystore`
   - text fields `keystore-password`, `key-alias` and `key-password`
2. Create a service account with read access to that vault.
3. Add its token as the repository secret `OP_SERVICE_ACCOUNT_TOKEN` (**Settings → Secrets and variables → Actions**).

If you use other vault, item or field names, update the `op://` references in the workflow.

Before each release, bump `expo.version` and `expo.android.versionCode` in `app.json`; Play rejects a `versionCode` it
has already seen, and a tag build fails if the tag doesn't match `expo.version`.
