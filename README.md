# electron-update-from-npm

Publish your Electron app to npm or GitHub, and people can run it without an installer:

```sh
npx my-app                                    # try it
npm i -g my-app                               # install it from the npm registry
npm i -g github:owner/my-app --allow-git=all  # or straight from GitHub, private repos too (npm 12 needs --allow-git)
my-app                                        # then launch it
```

This package adds what an installer would have given you: auto-update and Start Menu / Desktop shortcuts. You need **no code signing** and **no release server**: `npm publish` or a pushed `v<version>` tag is your release.

## Why not electron-updater?

[electron-updater](https://www.npmjs.com/package/electron-updater) is built for shipping to the public, so it requires a bit too much: a builder for installers, a release server, code signing (or macOS won't update you and Windows calls you malware), and a token baked into the app for private repos.

For a dev tool or a private team app, that's too much hassle. This package skips all of it by simply distributing your app through **npm**:

- **No installers, no signing** (`npm i -g` skips the OS's download checks)
- **No release server**
- **Auto-updates inside the app**
- **Demo run (`npx my-app`)**
- **Private repos, no token in the app** (npm uses each user's own GitHub sign-in)

All it asks is Node and npm on your users' machines, and each update is a full `npm i -g`. Perfect for dev tools and team apps; for apps aimed at everyone, electron-updater is still the way.

### And why not update-notifier?

[update-notifier](https://www.npmjs.com/package/update-notifier) is great for CLIs: it prints an "update available" box and leaves `npm i -g` to the user. An app opened from a shortcut has no terminal, so nobody would see it. This package checks, installs and reopens the app itself.

## Install

```sh
npm install electron-update-from-npm
```

Your users install and update the app with npm (not pnpm or yarn), whatever you develop it with.

## Quick example

```js
import { app, BrowserWindow } from 'electron'
import { NpmUpdater } from 'electron-update-from-npm'
import pkg from './package.json' with { type: 'json' }

const updater = new NpmUpdater(pkg) // checks npm for pkg.name, newer than pkg.version

app.whenReady().then(async () => {
  const win = new BrowserWindow()
  win.loadFile('index.html')

  // Your own update UI
  const update = await updater.check()
  if (update?.type === 'update') showUpdateButton(update.latest, () => updater.install(update.spec))
  if (update?.type === 'install') showInstallButton(() => updater.install(update.spec)) // under npx

  // Or a native dialog: "My App 1.3.0 is available" → Update now / Later (skips npx runs unless { offerInstall: true })
  updater.prompt()
})

updater.createShortcuts({ name: 'My App' }) // runs at startup, so still before the first window
```

## API

```js
const updater = new NpmUpdater(pkg, { // your app's package.json: its name, version, and the `bin` that reopens it
  source,               // default: npm, for pkg.name newer than pkg.version.
                        // 'github:owner/repo', for `npm i -g github:owner/repo`: checks that repo's highest v<version> tag.
                        // Tag each build to match its package.json version, e.g. in CI: npm pkg set version=0.1.0-build.<run number>
  dev: false,           // a dev-server run of a repo checkout: checks anyway (installing replaces your global install
})                      // and doesn't reopen), writes no shortcuts

const update = await updater.check() // asks again on each call, e.g. on a timer for an app left open
// → null                                         up to date, or a repo checkout
// → { type: 'update', current, latest, spec }    a newer version for an npm i -g install
// → { type: 'install', spec }                    running under npx, at once and offline too: offer npm i -g
// → { type: 'problem', problem, message, fix }   with a source: git can't sign in, signed in as an account
//                                                without access, or isn't installed (prompt() shows it)
//   update.spec is what gets installed: 'my-app@1.3.0', or 'github:owner/repo#v1.3.0' with a source;
//   for 'install' it's 'my-app', or absent with a source (install() looks up the latest tag)

await updater.install(update.spec) // close, npm i -g with its progress in a terminal, reopen via
                                   // your package.json `bin` (the old version if it failed); without an argument,
                                   // installs what the last check found

updater.createShortcuts({ // Start Menu + Desktop on Windows, your app's own bundle in ~/Applications on macOS (then restarts
                          // the app from it), an applications menu entry on Linux; once per npm i -g, none under npx
  name,                 // shortcut name (default: app.getName()); a repo checkout gets "<name> (local)"
  appId,                // reverse-DNS app id (default: com.electron.<package name>)
  description,          // Windows and Linux tooltip
  icon,                 // a PNG, absolute or relative to your app folder (default: Electron's icon, none on Linux)
  schemes,              // macOS, Linux: links that open your app, e.g. ['my-app'] for my-app://… (default: none)
})                      // never throws: a failed write is logged, and retried on the next launch

await updater.prompt({ offerInstall: false })        // optional: a native "Update now / Later" dialog instead of your own UI;
                                                     // offerInstall also asks npx runs to install globally

updater.launchMode      // 'npm-global' | 'npx-temp' | 'npm-start' (repo checkout) | 'npm-dev' (with { dev: true })
                        // without electron: launchMode(dir) from 'electron-update-from-npm/launch-mode'
updater.inBundle        // macOS: true when running from that bundle; otherwise the Dock shows Electron's icon,
                        // unless you set yours with app.dock?.setIcon(icon)
                        // in the bundle, app.getAppPath() is a link: fs.realpathSync() gives the real folder

launcher(appDir, electron) // from 'electron-update-from-npm/launcher', for your bin: the Electron to start your app with
                           // (the bundle's on macOS once there is one, else the one you pass)
```

## macOS specifics

- **Your app in the Dock, not Electron**: the shortcut is a copy of Electron with your app's name and icon. When started from a terminal, your app restarts into that copy. To avoid the restart, start it [like this example](example/shortcuts/bin.js).
- **Links that open your app**: links like `my-app://…` can open your app too, on Linux as well, [like in this example](example/shortcuts/main.js).
- **The terminal's PATH**: apps opened from Finder or the Dock don't get it, so `new NpmUpdater()` sets `process.env.PATH` to your login shell's when it has no `node`. Create it before starting processes that need that PATH.

## Dependencies and bundling

Users don't get your `package-lock.json`, so npm may install newer dependencies than you tested. To avoid that, bundle what you can and keep it in `devDependencies`. Leave only `electron`, this package and native modules in `dependencies`, at exact versions (`npm i -E`).

Your bundler must skip those `dependencies`. electron-vite 5+ already does; in plain Vite:

```js
build: { rollupOptions: { external: Object.keys(pkg.dependencies) } } // pkg is your package.json
```

## License

MIT
