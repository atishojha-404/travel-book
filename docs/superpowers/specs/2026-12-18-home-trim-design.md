# Maps without the journey to and from home — design

Roadmap 2, project 10 (idea #16 in `docs/ideas/2026-12-14-next-features.md`). Outline approved 2026-12-18.
The owner said "you make the calls"; every *(Call)* below is mine.

## Why

Photos taken at home and on the drive out shrink the trip on every map: a Pune → Goa holiday draws Pune and the
highway, and Goa becomes a corner. Polarsteps leaves stops near the start and end out of its overview for this
reason. Flights home are already gone (the route splits at hops over 300 km/h and keeps its biggest part); ground
journeys are not.

## Goals

- When a trip starts and ends at the same place, the maps leave out photos near that place taken in the first or
  last 48 hours of the trip.

## Non-goals

- Guessing home on one-way trips; a setting for where home is; removing photos or pages from the book.
- Changing maps already in a book (only new layouts and newly added route map pages).

## Anti-goals

- Trimming a map down to nothing, or to a single spot.
- Trimming the destination itself when the journey home was a flight (see "Home" below).
- Changing day numbers.

## Design

All in `routePoints` (`src/core/layout/routeMap.ts`), so every map and distance reads the same route: the route map
page, day maps, chapter maps and the Day piece's distance.

### Home

- From the cleaned points before the split into segments (after step 3, the spike pass): if the first and the last
  point are within **30 km** of each other, home is the first point. Otherwise there is no home and nothing changes.
  *(Call: taking home before the split means a flown trip, whose home ends are already cut off, finds no home points
  in the kept segment and is untouched, even though its kept part starts and ends at the destination airport.)*
- Trip start and end are the times of those first and last cleaned points.

### Trimming

- After step 5 (the biggest segment), drop every point within 30 km of home whose time is within **48 hours** of the
  trip start or of the trip end.
- If what is left is not `routeUsable`, return the segment untrimmed.
- Day numbers are worked out before any of this and do not change. A day whose points are all trimmed has no day
  map (as for a day without GPS today).

## Left to the builder

Constant names, whether the trim is a helper (e.g. `trimHome`), and tests. Tests should cover: a round trip by road
(home points dropped, destination kept); a one-way trip (unchanged); a flown round trip (unchanged); a home photo on
a middle day (kept); a trip where trimming would leave too little (unchanged); start and end 48 h edges.

## Calls after the builder check

- **Home also needs the trip to go somewhere.** Home exists only when the first and last cleaned points are within
  30 km of each other **and** some cleaned point is at least **100 km** from home. A loop trek from a trailhead, a
  city break, or any trip that never goes 100 km from where it started is left untouched. *(Call: a journey from
  home worth leaving out is a long one; short loops are the trip itself.)*
- **The pin and flag move** to the first and last kept points (where the trip proper begins and ends), and the first
  drawn day's number goes beside the pin, whatever day that is. Intended.
- **Departure and return days lose the drive's distance.** The Day piece's distance for those days covers only kept
  points, or is empty when all of the day's points are trimmed. Intended: the drive from home is not the trip.
- **The 48 h windows stay anchored to the first and last cleaned points** before the split, not to the kept segment.
- **"Too little" stays `routeUsable`.** Because only points within 30 km of home are dropped and some point is at
  least 100 km away, a trimmed route always keeps that far point, so it can never shrink to one spot.
- **Tests use new, spread-out, multi-day fixtures** for the trim (the existing route fixtures are small clusters that
  will find no home under the 100 km rule). Playwright runs in full, since the e2e trip fixtures may change.

## Calls after the final review (2026-12-18)

- **Home must be a place you mostly were not.** Home exists only when, besides the 30 km and 100 km rules, more
  than half of the cleaned points are over 30 km from it. A stay in Goa with a day trip to Gokarna (first and last
  photos in Goa) no longer takes Goa for home; a Pune → Goa road trip still finds Pune. *(Call: a round trip that
  starts and ends at its main base, such as a Kochi loop with few Kochi photos, can still lose its base's first and
  last two days from the maps — the "hotel" risk accepted in the outline.)*
- **Trim before the split, not after.** Home points are dropped from the cleaned points before the route is split at
  flights and the biggest part chosen, so a trip with many home photos before a flight keeps the destination. If
  the result is not `routeUsable`, the route is worked out as before, untrimmed.
- Correction to "Too little stays `routeUsable`" above: the far point can sit in another part of a split route, so
  the trim can still leave too little; the `routeUsable` fallback is what guarantees a map.
