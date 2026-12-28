# Where will you print this?

Built from the owner's brief of 2026-12-24.

## Why

Printers want opposite things. Prodigi wants one file with the covers inside and no bleed; WhiteWall wants two files, with
bleed on three sides only. The app has most of the settings, but the person has to know what to enter, and nothing says that a
book is too short, or of a size that printer doesn't sell, until the printer refuses it.

## What the person sees

First on Export, a card **Where will you print this?**

- **Another printer** (the default): the settings below, just as before.
- **Prodigi**, **WhiteWall**: with the kinds of book each makes.
- **At home**: a button that leads to the booklet card.

With a printer chosen the card shows **what it asks for** and the app does, **what this app can't do** of it, and **your book
against these rules**: a list of what doesn't fit, each with its way out (another page size, volumes, print quality, the page
to look at). Below stand the day the rules were read, plain links to the printer's pages, and "check their page before you pay".
The print-shop card, whose settings the choice makes, is not shown; quality, copies, volumes, Cancel and the result are as ever.

Two printers that are not in the list are named with the reason: Blurb and CEWE.

## The rules, and where they come from

All in `src/core/printers.ts`, each printer with its pages' addresses and the day they were read (2026-12-24).

**Prodigi** (its technical guide of 5 December 2025 and its three product pages). One PDF; first page the front cover, last page the back
cover; page 2 is the first inside page **and lies on the right**, as the insides of the covers can't be printed. Even count,
covers included. Softcover 20 to 300, hardcover 24 to 300 (500 on one paper), layflat 18 to 122. No bleed, no marks. 10 mm clear; about 6 mm
hidden at the fold, none on layflat. RGB, 300 dpi. Its help centre refuses automated reading, so nothing from there is used.
The guide lists sizes in inches (9 × 9 and so on), the product pages A5, A4 and 21 cm squares; the product pages are what is sold, so those are
offered. Sizes the pages don't clearly give for a kind of book are marked "not sure".

**WhiteWall** (its photo book page, its PDF pages and help articles). Two PDFs. Pages with 3 mm at the top, bottom and outside, none at the fold. The cover is
one sheet with 10 mm all round, 5 mm clear, 2 mm beside the spine, and a crease 10 to 12 mm from it. 28 pages and up, in fours,
to 200, or 112 on photo paper. sRGB, PDF 1.4 or later, 180 to 300 dpi. Up to 250 MB for the cover; for the pages one article says 1 GB and another 1.5, so 1 is used.
The exact page and cover measurements appear only while ordering.

**Not offered: CEWE.** The brief hoped for it. Its guide asks for its own preset, which makes PDF 1.3, and says the version is checked on upload;
the app's stickers and tape need see-through parts, which that version doesn't have. Its page sizes are published only as "approx.". **Blurb** asks for
PDF/X-3 in CMYK, which the app can't make either. Both are named on screen with the reason.

## Decisions

**A left page stays a left page.** In the book page 2 is on the left, facing page 3. Put into Prodigi's file as it is, it would land on the right, and every
panorama and facing pair would be torn apart. So one blank page goes after the front cover and one before the back cover. WhiteWall's file of
pages begins and ends with a blank one, as the app's inside file does today.

**Too few pages are filled up** with blank ones at the end, in the file only, and the screen says how many. The least is what is paid for anyway. Too many
can't be mended so: that is said, with the split into volumes.

**The book is never changed by choosing.** Not its pages, size or margins. Bleed, count, boxes and blank pages are made in the file. Page size
goes through the app's own size change and its question. The safe margin can be set to the printer's with a button, and says what it does.

**Bleed.** Pages are drawn at the book's bleed and cut to what is asked. Where the book has less than is asked, backgrounds are drawn larger and
photos that run off the page are carried on to the new edge. The cover's 10 mm is made in the same way, so a photo cover runs to the edge of the sheet
and not to a band of plain colour. Words keep their place.

**Spine and cover size** depend on paper and page count, and WhiteWall shows them only while ordering. The card asks for them (spine, and if they
differ, the file's width and height). Until then the spine is an estimate and is listed as something to do. They are kept with the page count and the page size they
were typed for, so a book that grew, a volume of another length, or pages of another size ask again.

**Only a listed size passes.** WhiteWall gives rounded sizes, so the exact one may be a little off. The app doesn't guess at that: a size near a listed one is
listed as wrong, with the offer to change it, until the person ticks that it is the size on the printer's own page. The tick is for that size and kind of book, and goes when either
changes. It is then named as something the app can't check.

**A picture across two pages** goes against Prodigi's guide for soft and hard covers ("never create spreads as single images spanning two pages"). The pages are named, and Layflat or
"Back to one page" offered; nothing is changed until asked.

**Distances are the printer's own**, with 0.05 mm for rounding, not the 1 mm of the general check. Tape and drawings may well run off a page, so they are only mentioned. Once the
margin is set, what is still too near is listed page by page, with the two ways to put it right.

**When nothing is wrong** the card says that nothing *the app can check* goes against the rules, and right there what it can't meet or check: PDF/X-4 and see-through parts, sharpness
(the general check has it), faces.

**Where two of a printer's pages differ** the stricter number is used, the card says so, and both pages are linked.

**Exporting is always possible.** The list says what goes against the rules, also beside the button; the person decides, since the printer may have changed them. Nothing on
screen says that a printer will accept a file.

**Kept in the book** as an optional `printer: { id, kind, rules, size, measures }`; `version` stays 1 and an older app drops it. `rules` is the number of the
rules at the time of choosing. When the app's rules have a higher number, the card says what changed, until it is confirmed. A test holds
a fingerprint of each printer's rules, so they can't be changed without a new number. A choice the app doesn't know (removed, or from a newer version) is kept as it is, exported as
"Another printer", and said so. A saved look carries printer and kind, never the measurements or the tick for the size.

**Another printer** runs the very same code as before.

## Edge cases

- No back cover: an empty one is added, or the last page would be printed on the outside.
- Book without crew, missing photos, languages, Cancel: as in the other exports, by the same code.
- A typed cover size that can't belong to this book is not used, and is said so.
- Screen quality is listed as against the rules.
- A file over the printer's limit is reported once it is made.

## Left out

Logos, prices, ordering. CMYK, PDF/X, PDF 1.3. Files for a local album shop (a later job). Which side WhiteWall's first page lies on isn't written on its pages;
the file begins with a right-hand page, and the card says to look at their preview.
