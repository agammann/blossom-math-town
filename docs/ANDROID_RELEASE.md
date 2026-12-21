# Android releases on GitHub

Keep the application ID `io.github.agammann.blossom`. Increase `versionCode` and set `versionName` in `android/app/build.gradle` for each Android release. Stop on any failed check. The CI debug APK is only for development.

## Set up the release key once

The public SHA-256 certificate fingerprint for the Android release line starting with 1.0.4 is `161ad365a8bc7a6fac1c5bacdf83c222c7bb67c8bf7c04502bab00ac8407c176`. Reuse the existing key for updates. Only perform the initial setup once.

[1.0.2](https://github.com/agammann/blossom-math-town/releases/tag/v1.0.2) and [1.0.3](https://github.com/agammann/blossom-math-town/releases/tag/v1.0.3) used different Android debug certificates. Neither is a suitable public release key. Start a new signing history with 1.0.4 (code 5).

1. On the signing computer, use Android Studio's **Generate Signed Bundle / APK → APK → Create new** to create a dedicated keystore outside the checkout and synced folders. Use a unique password, a Blossom-specific alias and at least 25 years of validity. Keep credentials in a password manager. Never upload the keystore or put passwords in commands, Gradle files or CI.
2. Save an encrypted backup on a separate device. Restore it to a private temporary location. Run `keytool -list -v -keystore KEYSTORE -alias ALIAS` with the actual path and alias on each copy. Compare the SHA-256 certificate fingerprints and record the verified fingerprint separately.
3. In a disposable copy of the reviewed source, set only the Android version to `1.0.3-rehearsal` (code 4). Build a private release APK as below with the **restored** key. Verify its signer with `apksigner verify --verbose --print-certs rehearsal.apk`. Keep this file private for the emulator test.
4. For every subsequent build, select the **existing** keystore and alias. If the key is missing, stop and restore it from backup.

## Build and check the final APK

Use JDK 21, Android SDK platform 36, Python 3 and Android SDK Build Tools (`aapt` and `apksigner` on PATH). Run `npm ci`, `npm test` and `npm run android:sync` from the repository root. Open `android/` in Android Studio and generate a signed **release** APK with the verified key. Keep the output outside the repo. Use the exact signed file intended for download for all checks.

Download the **previous published APK** from GitHub and verify its file hash against the release. In the examples below, replace the example filenames with paths to those files. Run from the repo root.

```sh
python scripts/verify-apk.py --apk candidate.apk --report android/build/apk-report.json
```

The release checker requires `Number of signers: 1` and exactly one certificate SHA-256 digest. Build Tools 36.0.0 labels the signer `Signer #1` and 37.0.0 uses `V3.0 Signer:`. Compare the certificate digest with the recorded fingerprint. The public key digest is a separate value.

For **1.0.4 only**, replace `VERIFIED_SHA256` with the fingerprint from the verified backup (hex, with or without colons). This check pins the exact published 1.0.3 APK and requires a different, explicitly selected signer. It reports a reinstall, never an in-place upgrade.

```sh
python scripts/check-android-release.py previous.apk candidate.apk --first-release-cert VERIFIED_SHA256
```

For **every later update**, require a matching signer and a higher version code. A failed comparison blocks publication.

```sh
python scripts/check-android-release.py previous.apk candidate.apk
```

## Test on a disposable emulator

Select a clean emulator with `adb -s` and use its serial throughout. Blossom resets sound and Calm motion on launch, so use a persistent Android per-app setting for this test.

- **1.0.4 only.** Install the published 1.0.3 APK and confirm `adb -s SERIAL install -r candidate.apk` fails with a signing mismatch. Test a fresh install of the candidate on a clean emulator. Include the following warning in the release notes. **Updating from 1.0.2 or 1.0.3 requires a one-time uninstall and reinstall. Uninstalling clears local data and settings.**
- **Every release, including 1.0.4.** On a separate clean API 29 or newer emulator, use the private `rehearsal.apk` in place of `previous.apk` for the first positive test. Label this as a rehearsal. For every later update use the actual previous release. Restrict background activity for Blossom, then update without uninstalling or clearing data.

```sh
adb -s SERIAL install previous.apk
adb -s SERIAL shell cmd appops set io.github.agammann.blossom RUN_ANY_IN_BACKGROUND deny
adb -s SERIAL shell cmd appops get io.github.agammann.blossom RUN_ANY_IN_BACKGROUND
adb -s SERIAL install -r candidate.apk
adb -s SERIAL shell cmd appops get io.github.agammann.blossom RUN_ANY_IN_BACKGROUND
adb -s SERIAL shell dumpsys package io.github.agammann.blossom
```

Check that both reads show `deny`, the installed version code increased and Blossom opens offline. This verifies an Android setting only. Record the emulator API, results, APK file hash and signing certificate fingerprint before publishing the same file.

[Android signing guidance](https://developer.android.com/studio/publish/app-signing) · [Android update requirements](https://developer.android.com/google/play/app-updates)
