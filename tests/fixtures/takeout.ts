// A made-up download from Google Photos: which files it has and what its JSON files say. Every picture is generated.
import { makeJpeg } from './make'
import type { Entry } from './zip'

export const seconds = (utc: string) => String(Date.parse(`${utc}Z`) / 1000)
export const NOWHERE = { latitude: 0, longitude: 0, altitude: 0, latitudeSpan: 0, longitudeSpan: 0 }

/** What Google writes beside a photo; `utc` as '2024-11-05T04:15:00'. */
export function sidecar(title: string, utc: string, gps?: [number, number], uploaded = '2025-01-10T00:00:00'): string {
  const geo = gps ? { ...NOWHERE, latitude: gps[0], longitude: gps[1], altitude: 1300 } : NOWHERE
  return JSON.stringify({ title, description: '', imageViews: '3', creationTime: { timestamp: seconds(uploaded), formatted: '10 Jan 2025, 00:00:00 UTC' },
    photoTakenTime: { timestamp: seconds(utc), formatted: 'as they like' }, geoData: geo, geoDataExif: NOWHERE, url: 'https://photos.google.com/photo/x' }, null, 2)
}

const KATHMANDU: [number, number] = [27.7172, 85.324]
/** An album and its year, in two parts: the JSON files are in the first, most photos in the second. `shot(n)` is a picture that is like no other. */
export function takeout(shot: (n: number) => Uint8Array = (n) => makeJpeg({ make: `Shot ${n}` })): { one: Entry[]; two: Entry[] } {
  const root = 'Takeout/Google Photos/', album = `${root}Nepal 2024/`, year = `${root}Photos from 2024/`, long = 'Holiday_in_the_mountains_with_everyone_from_home' // 48
  const all: [string, number, string][] = [ // name, picture, what its JSON is called
    ['sunset.jpg', 1, 'sunset.jpg.supplemental-metadata.json'], ['view.jpg', 2, 'view.jpg.supplemental-metadata.json'], ['view(1).jpg', 3, 'view.jpg.supplemental-metadata(1).json'],
    ['lake.jpg', 4, 'lake.jpg.suppl.json'], [`${long.slice(0, 47)}.jpg`, 5, `${long.slice(0, 46)}.json`],
  ]
  const when: Record<number, string> = { 1: '2024-11-05T18:30:00', 2: '2024-11-05T04:15:00', 3: '2024-11-06T04:15:00', 4: '2024-11-07T04:15:00', 5: '2024-11-07T06:15:00' }
  const jsons = (dir: string): Entry[] => all.map(([name, n, json]) => ({ name: dir + json, deflate: true, data: sidecar(n === 5 ? `${long}.jpg` : name.replace('(1)', ''), when[n], KATHMANDU) }))
  const photos = (dir: string): Entry[] => all.map(([name, n]) => ({ name: dir + name, data: shot(n), deflate: n % 2 === 0 }))
  return {
    one: [
      { name: 'Takeout/archive_browser.html', data: '<html>' }, { name: `${root}print-subscriptions.json`, data: '{}' },
      { name: `${album}metadata.json`, data: JSON.stringify({ title: 'Nepal 2024' }), deflate: true }, ...jsons(album), ...jsons(year), photos(album)[0],
    ],
    two: [...photos(album).slice(1), { name: `${album}lake-edited.jpg`, data: shot(6) }, { name: `${album}lake.MP4`, data: 'moves' }, { name: `${album}film.MP4`, data: 'a film' }, { name: `${album}joke.webp`, data: 'x' }, ...photos(year)],
  }
}
