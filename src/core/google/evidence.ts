// How well a JSON file is borne out to be a photo's, and what is taken from several. Names alone settle little: Google
// cuts and numbers them, and two downloads have the same ones. So every file that may be a photo's is gathered (see
// ./sort), and weighed here by one measure: how well the title inside agrees with the photo's name, and how near the file
// lies. Only one that no other rivals counts, as no date is better than another photo's.
import { nameParts, readSidecar, type GoogleFacts } from './sidecar'

/** A JSON file that may be a photo's. */
export interface Claim<T> {
  json: T
  /** The photo it lies beside: the one in question, the same one in another folder, or its original. */
  of: string
  /** It has that photo's whole name in its own; without that only the title inside can say so. */
  whole: boolean
  /** Its number is the one Google gave the photo. */
  given?: true
  /** Its name differs in upper and lower case: the title has to be the very name. */
  strict?: true
  /** 0 in the same zip or Takeout folder, 1 in the same download, 2 anywhere. */
  near: number
  /** Beside the photo in question itself. */
  mine: boolean
  /** Names of other photos whose names begin alike, so that this file's cut name may be of them. */
  rivals?: ReadonlySet<string>
  /** Of a numbered photo and a cut name: the other files of that cut name. The numbers say something only if all are of one title. */
  row?: readonly T[]
  /** Numbered otherwise than the photo, or one of several photos may be meant: it says nothing for this one, but see the end of `factsOf`. */
  doubt?: true
}

/** Google cuts a photo's name so that it has so many letters with its ending; counted otherwise where they are not plain ones. */
const WHOLE = 51, SOME = 40
const ENDING = /\.[A-Za-z0-9]{2,5}$/
/** Google writes `_` for what a file's name cannot hold. */
const plain = (s: string) => s.normalize('NFC').replace(/[^\p{L}\p{M}\p{N}]/gu, '_')

/**
 * How well a title agrees with a photo's name: 5 it is the very name, 4 but for the number Google gave the photo, 3 the
 * name is the title cut short, 2 one of these with no ending to compare, 0 not at all. `perhaps`: whatever the
 * numbers, to see whether another photo has as good a claim.
 */
export function agrees(title: string, path: string, given = false, perhaps = false): number {
  const { stem, ext, n } = nameParts(path), end = ENDING.exec(title)?.[0] ?? ''
  if (end && end !== ext) return 0
  const whole = plain(end ? title.slice(0, -end.length) : title), own = plain(stem + n), bare = plain(stem)
  const cut = (name: string) => (/^[ -~]*$/.test(name + ext) ? name.length + ext.length >= WHOLE : name.length >= SOME)
  // One that goes on with nothing but a number may be another photo's, itself called so.
  const begins = (name: string) => cut(name) && whole.startsWith(name) && (perhaps || !/^_\d+_$/.test(whole.slice(name.length)))
  const how = whole === own ? 5 : n && (given || perhaps) && whole === bare ? 4 : begins(own) || ((given || perhaps) && begins(bare)) ? 3 : 0
  return how && !end ? 2 : how
}

/** How well a claim is borne out by the title in its file, from 5 to 0 for not at all; 1 is by the file's name alone. */
export function strength(c: Claim<unknown>, title: string | null): number {
  const how = title === null ? 0 : agrees(title, c.of, c.given)
  if (c.strict) return how >= 4 ? how : 0
  if (c.rivals && how) { const own = nameParts(c.of).base; for (const r of c.rivals) if (r !== own && agrees(title!, r, false, true) >= how) return 0 }
  return how || (c.whole ? 1 : 0)
}

const same = (a: GoogleFacts, b: GoogleFacts) => (a.utc === undefined || b.utc === undefined || a.utc === b.utc) && (!a.gps || !b.gps || (a.gps[0] === b.gps[0] && a.gps[1] === b.gps[1]))

/**
 * What the files that may be a photo's say of it. Of those that say different things one has to be better in some way and
 * worse in none: better borne out, or nearer, or else beside this very photo. Otherwise nobody can say, and it is null.
 */
export async function factsOf<T>(claims: readonly Claim<T>[], read: Read<T>): Promise<GoogleFacts | null> {
  return (await weigh(claims, read))?.facts ?? null
}

type Read<T> = (json: T) => Promise<string | null>
async function weigh<T>(claims: readonly Claim<T>[], read: Read<T>): Promise<{ how: number; c: Claim<T>; facts: GoogleFacts } | null> {
  const got: { how: number; c: Claim<T>; facts: GoogleFacts }[] = []
  for (const c of claims.filter((c) => !c.doubt).sort((a, b) => a.near - b.near || Number(b.mine) - Number(a.mine))) {
    // Nothing further away can be better than the very name.
    if (got.some((g) => g.how === 5 && (g.c.near < c.near || (g.c.mine && !c.mine)))) break
    const text = await read(c.json).catch(() => null), it = text === null ? null : readSidecar(text), how = it ? strength(c, it.title) : 0
    if (how && c.row && !(await Promise.all(c.row.map((j) => read(j).catch(() => null)))).every((t) => t !== null && readSidecar(t)?.title === it!.title)) continue
    if (how) got.push({ how, c, facts: it!.facts })
  }
  const beats = (a: (typeof got)[number], b: (typeof got)[number]) => a.how >= b.how && a.c.near <= b.c.near && (a.how > b.how || a.c.near < b.c.near || (a.c.mine && !b.c.mine))
  const best = got.find((g) => got.every((o) => same(g.facts, o.facts) || beats(g, o)))
  // Where a nearer file may be this photo's as well, though nobody can tell, one from further away is not surely.
  if (best) for (const c of claims) {
    if (c.near >= best.c.near) continue
    const text = await read(c.json).catch(() => null), it = text === null ? null : readSidecar(text)
    if (it?.title != null && agrees(it.title, c.of, c.given, true) && !same(it.facts, best.facts)) return null
  }
  return best ?? null
}

/**
 * What is said of an edited copy that may be of several photos: whichever it is of, when every one has a file that is surely
 * its own (in its download, and with its name for a title) and all say the very same time and place.
 */
export async function factsOfAll<T>(photos: readonly (readonly Claim<T>[])[], read: Read<T>): Promise<GoogleFacts | null> {
  let all: GoogleFacts | null = null
  for (const claims of photos) {
    const w = await weigh(claims, read), f = w?.facts
    if (!w || !f || w.how < 3 || w.c.near > 1 || f.utc === undefined) return null
    if (all && (all.utc !== f.utc || !all.uploaded !== !f.uploaded || String(all.gps) !== String(f.gps))) return null
    all ??= f
  }
  return all
}
