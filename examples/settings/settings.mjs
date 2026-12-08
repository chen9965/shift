export function readPreferences(saved) {
  return { theme: saved?.appearance?.theme ?? 'system' };
}
