# The store app (Android and iOS)

**What this is.** How the Navigate Wealth app for the App Store and Google Play
is built, what it changes in the web app, and why each choice was made.

**Who reads it.** Anyone touching `android/`, `ios/`, `capacitor.config.ts` or
`src/utils/platform/`, and anyone about to add a device feature such as push
notifications or biometric sign-in.

**Where the rest is.** The rules a screen must follow to work in the app are in
[`../GUIDELINES.md`](../GUIDELINES.md) §8.7 and §8.8. What is still to do, in
order, is in [`../ROADMAP.md`](../ROADMAP.md) §9b.

## The shape

The store app is a [Capacitor](https://capacitorjs.com) shell: a small native
Android app and a small native iOS app, each with one screen, and that screen
is a WebView showing **the same Vite build the website ships**. There is one
codebase and one set of screens. Nothing was rewritten and nothing in the stack
changed.

| Piece                    | Where                                                    |
| ------------------------ | -------------------------------------------------------- |
| Shell configuration      | `capacitor.config.ts`                                    |
| Android project          | `android/` (open in Android Studio)                      |
| iOS project              | `ios/` (open in Xcode; Swift Package Manager, no Pods)   |
| "Am I the store app?"    | `src/utils/platform/nativeApp.ts`                        |
| Icons and splash screens | `scripts/brand/generate-native-app-assets.mjs`           |
| Build check              | `.github/workflows/mobile-build.yml`                     |
| App identity             | `co.navigatewealth.app`, named "Navigate Wealth"         |
| Capacitor version        | 8, because it runs on the repository's Node 22 (see end) |

`android/` and `ios/` are committed. They are real projects that will collect
real changes (permissions, signing, push), not build output. What Capacitor
copies into them on every sync is ignored by their own `.gitignore` files.

## How a build is made

```bash
npm run mobile:sync      # npm run build, then copy dist into both projects
npm run mobile:android   # open android/ in Android Studio
npm run mobile:ios       # open ios/ in Xcode (a Mac only)
npm run mobile:assets    # redraw icons and splash screens from the brand files
```

`npx cap sync` copies `dist` into `android/app/src/main/assets/public` and
`ios/App/App/public`. The app then serves those files to its own WebView from
a private address: `https://localhost` on Android and `capacitor://localhost`
on iOS. It does not load the website. A release of the app therefore carries
the web build it was made from, and a fix to a screen reaches phones through a
new app version, not through a Vercel deploy.

The `Mobile Build` workflow runs on GitHub when the native projects, shell
configuration, lockfile, Vite configuration, module resolution test or workflow
change. It also runs on demand. The Android job keeps a debug APK that installs
on a phone. The iOS job compiles for the simulator only. Installing on an
iPhone requires signing with an Apple Developer account. Both jobs are
advisory so the website can still ship if a native build fails.

### Repeating an Android build

The Android job checks the wrapper JAR, then builds with an empty Gradle home.
The wrapper checks the downloaded distribution against `distributionSha256Sum`.
The job cleans the outputs and rebuilds offline with Gradle's build cache
disabled. It uploads the second APK only if both builds produced a file. This
checks whether one dependency download is sufficient for a clean rebuild.
Debug signing and ZIP timestamps can differ between runs.

When upgrading Gradle, check both files against the
[Gradle release checksums](https://gradle.org/release-checksums/). Update the
wrapper JAR checksum in `mobile-build.yml` and the **all** ZIP checksum in
`android/gradle/wrapper/gradle-wrapper.properties` together.

On 14 December 2026 the first build of `834cf6e` failed during Kotlin classpath
resolution. The [same revision built on retry](https://github.com/ShawnDaPrawn/NavigateWealth/actions/runs/49248875426/job/151526613500).
The cold and offline classpaths also matched locally. The cause remains
unconfirmed. If this recurs, compare the failed dependency and repository with
the last successful run and retry the same revision before changing versions.

## What the web app does differently inside the shell

All of it hangs off one function, `isNativeApp()`. It reads the
`window.Capacitor` object the shell puts in the page, and does not import
`@capacitor/core`, so the website's entry bundle is unchanged.

1. **It is the installed app.** `isStandaloneDisplay()` answers true, so the
   store app is the portal exactly as the installed PWA is: it opens on Log
   in, uses the app's Log in and Sign up shell, and never shows the install
   prompt. A public page that one of its own screens names, such as the terms, is
   shown with a bar that leads back to the portal and out to the phone's browser
   (`src/components/pwa/WebsiteInApp.tsx`). The shell is asked about first because on
   Android it is itself a WebView, and its user agent carries the same marker
   that identifies another app's in-app browser.
2. **No service worker.** The files are already on the phone, and iOS offers
   no service worker at the shell's address.
3. **Emailed links point at the website.** A password-reset or verification
   link built from `window.location.origin` would read
   `https://localhost/reset-password`. `linkOrigin()` returns the public site
   there and the page's own origin in a browser.
4. **The API answers the shell.** The Edge Function's CORS allow-list always
   includes the shell's two origins (`NATIVE_APP_ORIGINS` in
   `cors-origin.ts`), whatever `NW_ALLOWED_ORIGINS` says. They are never
   accepted as a place to send someone back to.

## Push notifications: what is in place, and what is not

Built end to end, and not yet run on a phone.

**In place**

- A Firebase project, `navigate-wealth-app` (shown as "Navigate"), in the
  Google organisation that also holds NavigateEd, owned by
  `info@tokensoft.tech`. It has an Android app and an iOS app registered, both
  as `co.navigatewealth.app`.
- `@capacitor-firebase/messaging`, linked into both native projects. It
  returns one Firebase token on Android and on iOS; Capacitor's own push
  plugin returns Apple's token on iOS, which Firebase cannot send to.
- The two files that tell each app which Firebase project is its own:
  `android/app/google-services.json` and `ios/App/App/GoogleService-Info.plist`.
  **They are identifiers, not secrets.** Every installed copy of the app
  carries them, and Firebase documents them as not secret. The key in
  each only names the project; what it may be used for is limited in the
  Google Cloud console, not by hiding it.
- **Firebase starts switched off.** `firebase_messaging_auto_init_enabled` is
  false in the Android manifest and `FirebaseMessagingAutoInitEnabled` is
  false in `Info.plist`. Left on, the SDK registers every phone with Google
  and creates a push token on first launch, before the client has been asked.
  The app must ask first.
- `AppDelegate.swift` passes iOS's push callbacks to the plugin.
- **The app asks, registers and opens taps** (`src/utils/push/nativePush.ts`).
  The "Notifications on this device" card on the client's `/security` page
  asks for permission only when the client turns it on, then sends the
  plugin's token to the `notifications` function as platform `android` or
  `ios`. A tapped notification opens its portal page (only a portal path);
  a rotated token is registered at once; the token is refreshed daily; and
  signing out stops sending to the phone. The plugin is imported lazily and
  only behind `isNativeApp()`, so the website never loads it. Android 13's
  notification permission comes from the plugin's own manifest.
- The server half is shared with the PWA: tokens go in `push_devices` and
  are sent to by the `notifications` Edge Function. See
  [`push-notifications.md`](push-notifications.md).

**Not in place**

- **Not run on a phone.** The registration code is tested in Vitest against a
  fake plugin; nothing has been checked on a device.
- **The Firebase service account is not yet in the Edge Function's
  secrets**, so the card stays hidden in the app as on the web. ROADMAP §9b
  item 4.
- **iPhone push cannot work yet.** It needs the Apple Developer account: a
  push key uploaded to Firebase, and the Push Notifications capability on the
  app's signing identity. Neither can exist before the account does.
- **The Android key is unrestricted beyond Firebase's defaults.** Restrict it
  to this package and the release signing certificate once that certificate
  exists.

## Choices that look like oversights

- **The page stops short of the notch and the home bar.** `ios.contentInset`
  is `always`, and Android pads its WebView by default, so no screen has to
  know about safe areas yet. The price is a band of paper colour behind the
  status bar. Going edge to edge is a later step: add `viewport-fit=cover`,
  make the fixed bars pad themselves (Guidelines §8.8), then remove the inset.
- **Android backup is off** (`android:allowBackup="false"`). The signed-in
  session lives in the WebView's storage. Cloud backup and phone-to-phone
  transfer would copy it off the device.
- **The icon is the app icon, split, not redrawn.** Android's adaptive icon
  needs a background layer and a foreground layer. The script cuts
  `public/brand-assets/navigate-wealth-app-icon.svg` (the True North compass
  on white, which `npm run brand:assets` also makes the installed web app's
  icons from) into its background rectangle and its mark, so the store icon
  and the installed web app's icon are the same artwork.
- **The splash is paper with the compass for light backgrounds**, the colour of the
  screen that follows it. The WebView's own background is the same colour, so
  nothing flashes white before the first paint.
- **Nothing native is hand-edited beyond that.** The rest of both projects is
  what `npx cap add` wrote, so a Capacitor upgrade can be applied cleanly.

## What behaves differently from a browser, and is not handled yet

These are true today and matter before clients use the app. Each has an item
in ROADMAP §9b.

- **Downloads.** An Android WebView does not save a file the way Chrome does,
  and a `blob:` download does nothing. Documents, statements and signed PDFs
  need a shared download-or-share helper.
- **New tabs.** `window.open` and `target="_blank"` leave the app for the
  phone's browser. That is right for a link to another site and wrong for a
  document preview.
- **Links from emails open the website, not the app.** Reset password and
  verify email work, in the browser. Opening them in the app needs universal
  links (iOS) and app links (Android).
- **Google Analytics loads in the app** as it does on the site, and reports
  `localhost` page addresses. Both stores ask what an app collects, so this is
  a decision to make before submission: declare it, or switch it off in the
  shell. Vercel's two analytics scripts are simply absent there.
- **The app carries the whole website.** `dist` is about 75 MB, most of it
  marketing imagery the portal-only app never shows. Trimming what is copied
  in is worth doing before release.
- **Staff screens.** The admin runs in the shell and was not adapted for it.
  Its flows that build links from the page address (e-sign links, the LinkedIn
  connection, the Linktree address) would produce `localhost` links there.
  The app is for clients first; staff use the website.

## Why Capacitor 8 and not 9

Capacitor 9's command-line tool needs Node 24. This repository, its CI and its
Vercel builds are on Node 22 (`.nvmrc`), and moving them is its own change.
Capacitor 8 needs Node 22, Xcode 26 and Java 21, and is still maintained. When `.nvmrc`
moves to 24, upgrade with `npx cap migrate` and let `Mobile Build` prove it.

`package.json` overrides the `tar` package that Capacitor 8's command-line
tool depends on. The version it asks for carries a high-severity advisory, and
the fixed one works: `npx cap add` and `npx cap sync` were run against it.
Remove the override when the tool asks for a fixed `tar` itself.

It overrides `plist` the same way (GHSA-rwwr, 2026-12-21): the tool and its
`native-run`, `xcode` and `simple-plist` ask for 3.x, and the fix is 5.x, an ES
module that Node 22 loads through `require`. It reads and writes the app's
`Info.plist` exactly as 3.x did. Remove that override too when the tool asks
for `plist` 5 itself.
