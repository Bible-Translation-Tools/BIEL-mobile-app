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

`.github/workflows/android-release.yml` builds a signed `.aab` (for Play Console) and a signed `.apk` (for direct
install) when a version tag like `1.2.0` is pushed, or when you run **Android Release** from the Actions tab.

To release, bump `expo.version` and `expo.android.versionCode` in `app.json`, merge to `main`, then tag that commit:

```powershell
git tag 1.2.0; git push origin 1.2.0
```

A tag run publishes a GitHub release named `BIEL 1.2.0` with both files attached and generated notes. Manual runs only
keep the files with the run's downloads. Upload the `.aab` to Play Console yourself.

Signing credentials come from the 1Password item `Google Play Upload BIEL Mobile` in the `DevOps` vault. Its fields are
`keystore-base64` (the keystore file, base64-encoded), `keystore-password`, `alias-name` and `alias-password`. The
workflow reads them with a 1Password service account. Gradle builds the bundle and APK unsigned, then
`scripts/sign-android-release.sh` signs both and checks each one is signed by the upload key, so the build and its
dependencies never see the keystore.

Repository setup (**Settings → Environments**):

1. Create an environment named `release`.
2. Add the secret `OP_SERVICE_ACCOUNT_TOKEN` to that environment, and delete the repository-level copy so only this
   environment can read it.
3. Under **Deployment branches and tags**, allow only `main` and tags matching `[0-9]*.[0-9]*.[0-9]*`.
4. Optionally add required reviewers, so each release run waits for approval before it can read the token.

Play rejects a `versionCode` it has already seen, and a tag build fails if the tag doesn't match `expo.version`.
