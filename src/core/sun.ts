// Sun position from NOAA's "General Solar Position Calculations" (no refraction correction).
const RAD = Math.PI / 180

/** The year's angle (radians) at utcMs, as NOAA's formulas use it. */
function yearAngle(utcMs: number): { g: number; hour: number } {
  const d = new Date(utcMs)
  const startOfYear = Date.UTC(d.getUTCFullYear(), 0, 1)
  const dayOfYear = Math.floor((utcMs - startOfYear) / 86_400_000) + 1
  const hour = d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600
  const daysInYear = (Date.UTC(d.getUTCFullYear() + 1, 0, 1) - startOfYear) / 86_400_000
  return { g: ((2 * Math.PI) / daysInYear) * (dayOfYear - 1 + (hour - 12) / 24), hour }
}

/** The sun's declination (radians) for the year angle g. */
const declination = (g: number): number =>
  0.006918 -
  0.399912 * Math.cos(g) +
  0.070257 * Math.sin(g) -
  0.006758 * Math.cos(2 * g) +
  0.000907 * Math.sin(2 * g) -
  0.002697 * Math.cos(3 * g) +
  0.00148 * Math.sin(3 * g)

export function sunElevation(utcMs: number, lat: number, lon: number): { deg: number; morning: boolean } {
  const { g, hour } = yearAngle(utcMs)
  const eqtime =
    229.18 *
    (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g))
  const decl = declination(g)
  const utcMinutes = hour * 60
  const tst = (((utcMinutes + eqtime + 4 * lon) % 1440) + 1440) % 1440
  const ha = tst / 4 - 180
  const cosZ = Math.sin(lat * RAD) * Math.sin(decl) + Math.cos(lat * RAD) * Math.cos(decl) * Math.cos(ha * RAD)
  const zenith = Math.acos(Math.min(1, Math.max(-1, cosZ))) / RAD
  return { deg: 90 - zenith, morning: ha < 0 }
}

/**
 * 'sunrise' or 'sunset' when the sun is between -4° and 6° at that place and time; null otherwise, and on a day the
 * sun does not cross the horizon there (midnight sun or polar night: |tan φ · tan δ| ≥ 1).
 */
export function sunLabel(utcMs: number, lat: number, lon: number): 'sunrise' | 'sunset' | null {
  if (Math.abs(Math.tan(lat * RAD) * Math.tan(declination(yearAngle(utcMs).g))) >= 1) return null
  const { deg, morning } = sunElevation(utcMs, lat, lon)
  if (deg < -4 || deg > 6) return null
  return morning ? 'sunrise' : 'sunset'
}
