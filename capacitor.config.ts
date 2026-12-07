import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Native shell for the Navigate Wealth app (Android and iOS).
 *
 * The shell wraps the same Vite build the website ships: `webDir` is the
 * `dist` folder `npm run build` writes, copied into each native project by
 * `npx cap sync`. There is no second codebase.
 *
 * `appId` is the app's permanent identity in both stores and in Firebase.
 * It can still change until the first store submission; after that it cannot.
 *
 * See docs/architecture/mobile-app.md.
 */
const config: CapacitorConfig = {
  appId: 'co.navigatewealth.app',
  appName: 'Navigate Wealth',
  webDir: 'dist',
  // What the WebView shows before the first paint: `--nw-paper`, the colour of
  // the splash and of the Log in screen, so nothing flashes white in between.
  backgroundColor: '#f6f4ef',
  ios: {
    // Keep the page clear of the notch, the status bar and the home bar.
    // The screens do not pad for those themselves yet (Guidelines §8.8), so
    // without this the top of every page sits under the clock. Android needs
    // no setting: Capacitor pads its WebView the same way by default.
    contentInset: 'always',
  },
  experimental: {
    ios: {
      spm: {
        packageOptions: {
          // The push plugin's Swift package and the Firebase SDK it depends on
          // otherwise collide on a package identity and Xcode refuses to
          // resolve them (capawesome-team/capacitor-firebase#959). The plugin's
          // own README asks for this. Needs Capacitor CLI 8.4 or later.
          '@capacitor-firebase/messaging': { symlink: true },
        },
      },
    },
  },
};

export default config;
