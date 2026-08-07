# Learniny mobile shell

This directory is the Capacitor shell for the existing Learniny web app.
It keeps the Next.js application and its server-side APIs unchanged while
providing Android and iOS native projects around the deployed web experience.

## Target URL

The packaged shell loads `https://www.vinceai.top` by default. Override it for
another deployment with `LEARNINY_WEB_URL` before running Capacitor commands.

## Android

```powershell
npm install
npm run sync:android
npm run build:android
```

The debug APK is written to `android/app/build/outputs/apk/debug/app-debug.apk`.

## iOS

The iOS Xcode project is generated under `ios/` and is synchronized with:

```powershell
npm run sync:ios
```

Opening and compiling the iOS project requires macOS/Xcode. A signed device or
TestFlight build also requires Apple Developer signing credentials.
