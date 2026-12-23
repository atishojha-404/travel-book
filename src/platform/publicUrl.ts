/** In a build, each folder of public/ by the name it got there, which changes with its contents (scripts/offline-release.ts). */
declare const __PUBLIC_FOLDERS__: Record<string, string>

/** Where a file of public/ is served, such as 'fonts/Kalam-Bold.ttf'. */
export function publicUrl(path: string): string {
  const folder = path.slice(0, path.indexOf('/'))
  const named = typeof __PUBLIC_FOLDERS__ === 'undefined' ? undefined : __PUBLIC_FOLDERS__[folder]
  return import.meta.env.BASE_URL + (named ?? folder) + path.slice(folder.length)
}
