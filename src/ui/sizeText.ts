/** A size for people: "812 KB", "3 MB", "1.2 GB". */
export function sizeText(bytes: number): string {
  const [n, unit] = bytes >= 1e9 ? [bytes / 1e9, 'GB'] : bytes >= 1e6 ? [bytes / 1e6, 'MB'] : [bytes / 1e3, 'KB']
  return `${n < 10 ? Math.round(n * 10) / 10 : Math.round(n)} ${unit}`
}
export const photosText = (n: number): string => `${n} ${n === 1 ? 'photo' : 'photos'}`
