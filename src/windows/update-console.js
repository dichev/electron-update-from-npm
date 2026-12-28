// @windows: a command run in a console of its own, which shows the update's progress.
// The title needs a space, or node leaves it unquoted and `start` runs it
export const inConsole = (title, command, args) => ['cmd', ['/c', 'start', title, command, ...args]]
