# Travel Book — next feature ideas

## Build order (roadmap 2)

We build these one at a time, in this order, each through the usual process: outline, spec, plan, build, review,
then merge and push on the owner's word. Tick an item when it is live. The order follows the research ranking
below, with items that share code kept next to each other.

- [x] 1. **Print-ready check:** flags photos too small for their size, text or faces near the trim or the fold,
  tiny captions, empty pages, missing photos and dark photos, before export. (#1, extended)
- [x] 2. **Photo to the page edge:** a full-bleed layout that runs off the page into the bleed. (#11)
- [x] 3. **Two-page panorama spread:** one photo across a spread, straight across for lay-flat binding, kept out of
  the fold (or split with a gap) for ordinary binding. (#12)
- [x] 4. **Print-shop cover file with spine:** a separate wide cover (back, spine, front), with the spine width from
  the page count. Includes page-count help and splitting long trips into volumes. (#1, #17)
- [x] 5. **Offline place names:** photo GPS gives place names for day headings, pieces, the back cover and the
  Places count. (#2)
- [x] 6. **Day line and mini map:** place, date, altitude and time of day on each day, with a small map of that
  day. (#7, #8)
- [x] 7. **"How it will print" preview and brightness lift.** (#13)
- [x] 8. **Hero page for each day's best photo** in auto-layout. (#14)
- [x] 9. **Chapter openers** for each day or place, with a small map. (#15)
- [x] 10. **Overview map without the journey to and from home.** (#16)
- [x] 11. **Friends' notes files.** (#5)
- [x] 12. **QR codes for videos and albums.** (#6)
- [x] 13. **Shareable flipbook and spread images.** (#3)
- [x] 14. **Keep earlier versions of a book.** (#18)
- [x] 15. **Writing prompts for each day.** (#4)
- [x] 16. **Reuse a book's look for the next trip.** (#10)
- [x] 17. **Dates and headings in other languages.** (#9)

Asked for after the roadmap was done:

- [x] 18. **Cover styles:** six more cover designs, any colour, and a back cover with a design of its own. Live since 2026-12-22.

The numbers in brackets point to the idea's full description in the sections below.

Written 2026-12-14, after the 7-project customisation roadmap, the polish fixes and the back cover went live. These
are ideas to try, not approved designs. Each one goes through the usual process before it is built: outline,
spec, plan, build.

Ranked by how much each helps someone end up with a finished book: printed, shared, or both. They are judged
against where people get stuck today: picking photos, writing, printing and sharing.

## Ideas from our own review

### Biggest gaps

1. **Print-ready check and print-shop cover.**
   - Add a "Check before printing" step that flags:
     - photos too small for their size on the page (they would print blurry);
     - text running into the margin or the centre fold;
     - empty pages;
     - missing photos.
   - Add an optional separate cover file in the form print shops ask for: one wide sheet with back, spine and
     front, with the spine width worked out from the page count.
   - Today the cover is inside the same PDF and nothing warns about print problems until after paying for a print.
2. **Place names without the internet.**
   - A small bundled list of world places turns photo GPS into names, so headings read "Day 2 · Kyanjin Gompa".
   - The same names can also fill ticket and postcard pieces, the back cover's facts line, and the "Places" count.
     Today that count only works when places are typed in by hand.
   - Stays fully offline.
3. **A version to share with friends who won't print.**
   - A single file that opens in any browser as a page-turning book.
   - Spread images for sending in a chat.
   - Most of the crew never hold the printed copy.

### Making the writing easier

4. **Writing prompts for each day.** Each day offers gentle prompts to tap and start writing, such as "Best thing
   we ate" or "What went wrong", in the style's handwriting font.
5. **Friends add their own notes.**
   - Each friend gets a small file, writes memories in their own browser and sends it back.
   - Their notes land on the right days.
   - No account or server is needed.

### Nice touches

6. **QR codes for videos.** Paste an album or video link and the app draws a QR code for it, offline, as a sticker
   on the page. Video can't play on paper.
7. **A small map on each day's page.** A little version of the route map for just that day.
8. **Altitude and time of day from the photos.** For example, "4,380 m · sunrise" on the day pieces.
9. **Dates and headings in other languages.** For example, Hindi month names and headings.
10. **Reuse a book's look for the next trip.** Save the style, cover and layouts once, and start the next book
    from them.

Suggested order: start with 1, because a blurry photo or a cut-off title is only discovered after paying for a print.
2 comes next, because one change improves headings, pieces, the back cover and the stats. 3 and 6 are cheap and
reach people who never open the PDF.

## Ideas from other travel photo book services

From the web research of 2026-12-14. The full report, with sources, is
[Travel photo book features](../research/reports/Travel%20photo%20book%20features.md).

What the research showed:
- **Trip apps build every page from trip data.** Polarsteps, FindPenguins and Journi make an overview map, a stats
  page, and a strip on each stop with place, date, weather, altitude and a mini map.
- **Every service offers full-bleed photos and two-page panoramas.** Panoramas across the fold are sold through
  lay-flat binding. No editor found handles the fold for ordinary bindings.
- **Users' most repeated print complaints** were:
  - books printing darker than the screen;
  - heads and text cut off at the trim with no warning;
  - faces lost in the fold;
  - whole projects lost with no earlier version to go back to.

New ideas the research adds to our list:

11. **Photo to the page edge.**
    - Today "Full page" stops at the safe margin.
    - Add a layout where the photo runs off the page into the bleed, like every book service offers. Small.
12. **Two-page panorama spread.**
    - One photo across both pages of a spread.
    - On lay-flat binding it runs straight across.
    - On ordinary binding the app keeps faces and detail out of the fold, or splits the photo with a small gap.
      None of the services found do this. Medium to large.
13. **"How it will print" preview and brightness lift.**
    - Show the page a little darker, as paper will.
    - Offer a gentle brighten for photos that will print dark. Small to medium.
14. **Hero page for each day's best photo.** Auto-layout gives the best photo of each day a full page, instead of only
    grids. Small.
15. **Chapter openers.** An opener page for each day or place, with its name, date and a small map. Small to medium.
16. **Overview map that leaves out the journey to and from home.** Like Polarsteps' rule that ignores stops within
    48 hours of the trip's start and end. Small.
17. **Page-count help and volumes.**
    - Warn when a book is longer than print shops allow.
    - Suggest splitting a long trip into volumes. Small.
18. **Keep earlier versions of a book.** Snapshots you can go back to, so lost work can be recovered. Small.

The research's ranking, merging both lists (on-list numbers refer to the first section):
1. Print-ready check, extended to flag dark photos, faces or text near the fold, and tiny captions (#1)
2. Photo to the page edge (#11)
3. Two-page panorama spread (#12)
4. Print-shop cover file with spine (#1)
5. Offline place names (#2)
6. Day line with place, date, altitude and time of day, plus a mini map (#7 and #8)
7. "How it will print" preview (#13)
8. Hero page for each day's best photo (#14)
9. Chapter openers (#15)
10. Overview map without the home journeys (#16)
11. Friends' notes (#5)
12. QR codes (#6)
13. Shareable flipbook (#3)
14. Page-count help and volumes (#17)
15. Earlier versions (#18)
16. Writing prompts (#4); the evidence for these was weak
17. Reuse a book's look, other languages (#10, #9)

Caveats:
- Reddit blocked automated reading, so firsthand opinions come from smaller samples: Trustpilot, Mumsnet and
  forums.
- Polarsteps details are mostly second-hand.
