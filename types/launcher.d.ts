/** The Electron an app's `bin` should start it on: @macOS the app's own bundle, once `createShortcuts()` has written it and while its Electron is the one npm installed; otherwise `electron`, as given. Runs on plain node. */
export function launcher(appDir: string, electron: string): string
