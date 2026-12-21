// One day's part of the trip's route: its points, its distance and a small map of it. Pure and offline; only page
// mm reach the map element. Kept free of pieces.ts so the day details piece can use it without an import cycle.
import { doodleFromStrokes, simplify, type StrokeMm } from '../doodle'
import { km as kmText, type LangId } from '../lang'
import { uid, type Box, type DoodleEl } from '../model'
import { ROUTE_COLOURS, haversineKm, projectRoute, routeUsable, type RoutePoint } from './routeMap'

const FAINT = '#b5b5b5'
const FRAME_MM = 0.3
const WHOLE_MM = 0.4
const PART_MM = 0.9
const DOT_MM = 1.6
const MARGIN_MM = 1.5
/** Under this a distance is not worth a label. */
const SHORTEST_KM = 0.1
/** The faint whole route is simplified at this tolerance: invisible at map size, and it keeps saved books small. */
const WHOLE_SIMPLIFY_MM = 0.05

/**
 * The day's points in the route, preceded by the last point of the nearest earlier day that has points (as the
 * Route map page joins a day's line); [] when the day has none. Route points are in time order, so that point is the
 * one just before the day's first.
 */
export function dayLeg(points: RoutePoint[], day: number): RoutePoint[] {
  const first = points.findIndex((p) => p.day === day)
  if (first < 0) return []
  const own = points.filter((p) => p.day === day)
  return first > 0 ? [points[first - 1], ...own] : own
}

/** Length (km) of the day's leg, or null when the day has no points in the route. */
export function dayLegKm(points: RoutePoint[], day: number): number | null {
  const leg = dayLeg(points, day)
  if (!leg.length) return null
  let km = 0
  for (let i = 1; i < leg.length; i++) km += haversineKm(leg[i - 1], leg[i])
  return km
}

/** Whether a day's distance is worth a label: 0.1 km or more. */
export const labelledKm = (km: number | null): km is number => km !== null && km >= SHORTEST_KM

/** '12 km', '3.4 km' under 10 km ('3,4 km' in French, Spanish and German), null under 0.1 km or without a distance. */
export function distanceLabel(km: number | null, lang: LangId = 'en'): string | null {
  return labelledKm(km) ? kmText(lang, km) : null
}

/** The map's shared drawing: frame, whole route faint, each day's leg in its colour, a dot at the first leg's first point. */
function routeMap(points: RoutePoint[], days: number[], box: Box, usable: boolean, role: 'day-map' | 'chapter-map'): DoodleEl | null {
  if (!usable) return null
  const drawn = days.filter((d) => points.some((p) => p.day === d))
  if (!drawn.length) return null
  const xy = projectRoute(points, box, MARGIN_MM)
  const flat = (ps: { x: number; y: number }[]) => ps.flatMap((p) => [p.x, p.y])
  const colourOf = (day: number) => ROUTE_COLOURS[(day - 1) % ROUTE_COLOURS.length]
  const legAt = (day: number) => {
    const first = points.findIndex((p) => p.day === day)
    return [...(first > 0 ? [first - 1] : []), ...points.flatMap((p, i) => (p.day === day ? [i] : []))]
  }
  const first = points.findIndex((p) => p.day === drawn[0])

  // Only the whole route is simplified; the legs keep every point.
  // The frame's corners are doubled so the curve-through-midpoints path stays a sharp square.
  const i = FRAME_MM / 2
  const [x0, y0, x1, y1] = [box.x + i, box.y + i, box.x + box.w - i, box.y + box.h - i]
  const strokes: StrokeMm[] = [
    { color: FAINT, widthMm: FRAME_MM, pts: [x0, y0, x1, y0, x1, y0, x1, y1, x1, y1, x0, y1, x0, y1, x0, y0] },
    { color: FAINT, widthMm: WHOLE_MM, pts: simplify(flat(xy), WHOLE_SIMPLIFY_MM) },
    ...drawn.map((d) => ({ color: colourOf(d), widthMm: PART_MM, pts: flat(legAt(d).map((k) => xy[k])) })),
    { color: colourOf(drawn[0]), widthMm: DOT_MM, pts: [xy[first].x, xy[first].y] },
  ]
  return { ...doodleFromStrokes(uid(), strokes, { simplify: false, box }), role }
}

/**
 * A small map of the trip in box: a faint frame, the whole route faint, the day's leg in its colour and a dot at
 * its first point. Null when the route is unusable or the day has no points in it. A caller drawing many days can
 * work out `usable` (routeUsable) once and pass it in.
 */
export function dayMap(points: RoutePoint[], day: number, box: Box, usable = routeUsable(points)): DoodleEl | null {
  return routeMap(points, [day], box, usable, 'day-map')
}

/** The same map for a chapter: one leg per chapter day (each in its day's colour) and a dot at the chapter's first point. */
export function chapterMap(points: RoutePoint[], days: number[], box: Box, usable = routeUsable(points)): DoodleEl | null {
  return routeMap(points, days, box, usable, 'chapter-map')
}
