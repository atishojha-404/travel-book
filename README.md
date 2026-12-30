# Travel Book

**Open the app: [atishojha-404.github.io/travel-book](https://atishojha-404.github.io/travel-book/)**

Turn a folder of trip photos into an editable, diary-style photo book, and export print-ready
PDFs: one copy per person on the trip, each with their own dedication page.

It is a static website that runs entirely in your browser. There is nothing to install, no
account to make, and your photos are never uploaded.

## What it does

New visitors first meet a page with a book in 3D that opens and turns its pages as they scroll. Whoever has used the app
in that browser, or has it installed, gets the start screen at once; so does everyone at an address that ends in `#start`.

- **Picks your best photos.** Open the trip folder and the app suggests the strongest shots:
  sharp, well exposed, with near-duplicates left out. You can change any choice,
  and fix a camera whose clock was wrong.
- **Takes albums from Google Photos.** The start screen tells how to download them. Choose or drop the zips as they
  are, several parts at once; photos without a date or place get what Google wrote beside them.
- **Takes friends' photos too.** Add someone's photos under their name, from a stick, a shared drive or a phone. You see
  whose each photo is, everyone is among the picks where a day has room, and each camera's clock is corrected apart.
- **Helps you choose, a few minutes at a time.** Go through the photos one by one, large on the screen: keep or skip
  each, by button, key or swipe. Alike shots come together, dark ones and screenshots last. Say how many you want, stop
  whenever you like, and carry on where you left off.
- **Builds the book for you.** Photos are laid out day by day as taped polaroids with captions,
  after a cover and a crew page. You get a finished first draft in one click.
- **Makes it personal for each friend.** Add everyone on the trip with a nickname, a face photo
  and a dedication note. Each person gets their own copy with their own dedication page.
- **Takes the diary you already wrote.** Paste it in, or open a text file: it is split by its dates, you check which day
  each part goes to, and the words land on that day's writing pages.
- **Lets you edit everything.** Drag, resize and rotate photos; write captions and notes; add
  stickers, stamps and washi tape; add or delete pages; undo and redo.
- **All pages at a glance.** See the whole book as small pages in its printed spreads, go to one, and
  move, copy, add or delete pages by dragging or with plain buttons. A photo across two pages stays whole.
- **Arrange by hand, neatly.** Things line up with each other as you drag them. Select several to move,
  space or delete them together, put one in front of another, and copy things from page to page.
- **Gives the book its own look.**
  - Four whole-book styles: Diary, Minimal, Vintage and Scrapbook.
  - Ten cover designs: kraft, cloth, a plain colour, a full-page photo, colour and photo, a framed or
    round photo, a collage of two to four photos, a pattern, or an illustrated travel scene (mountains,
    beach, city, forest, desert, snow). The front and the back each have their own.
  - Any cover colour: 16 ready-made ones, colours taken from your cover photo, or your own. The words
    stay readable on all of them.
  - A back cover with a blurb, small photos, trip facts and a barcode, each of which you can leave out.
  - Page papers: lined, dotted, grid, plain, kraft, cloth, watercolour, old map, or one of your
    own photos faded behind the page; plain papers come in six tints.
  - Eight fonts, from handwriting to typewriter to clean serif, including Devanagari.
- **Exports print-ready PDFs.** Proper bleed and trim boxes, photos at 300 dpi, page count padded
  to a multiple of four, text drawn as vector outlines. A smaller "screen" version is there for
  sharing on a phone.
- **Asks where you will print it.** Choose Prodigi or WhiteWall on Export and the app makes the files that printer's public
  pages ask for (covers inside or apart, bleed, page count), and lists what in your book goes against its rules first.
- **Makes a booklet to print at home.** Two pages on each side of a sheet, in the right order to fold and staple, with a
  test sheet that shows whether your printer turns the backs the right way.
- **Keeps your work.** The book is saved next to your photos as `travelbook.json`, with an
  autosave in the browser, so you can come back and keep editing later.
- **Fits phones and tablets.** The book gets the screen, and what stands beside it on a laptop comes in drawers.
  Tap to select, drag to move, swipe to turn the page, and zoom in with two fingers. Choose photos from
  the phone's gallery and give the trip a name: copies are kept in the browser, where you find the book again.

- **Opens without internet.** Once you have opened the app, all of it is kept in your browser, so it opens on a plane or in the
  hills, with everything working; see [Without internet](#without-internet).

Works in Chrome and Edge (best), Firefox and Safari; see [Browser support](#browser-support).

## Privacy

Your photos never leave your device. The app is just files served by a web page, and it only
ever fetches its own files (fonts, stickers, the HEIC and text-shaping WebAssembly), never anything
from another site, and nothing is uploaded anywhere. As a second line of defence, the built site's page
carries a Content-Security-Policy that has the browser block requests to other sites. It is set in the
page itself (GitHub Pages cannot send it as a header), so it covers the page but not the background
workers that decode photos, build PDFs and keep the app's files; those only ever load the app's own files. The dev server
(`npm run dev`) leaves it out. The book is
saved as `travelbook.json` in your trip folder (and, as a backup, in your browser's own storage).
Where the browser can't write into the folder, your browser's storage is the only place until you
press Save.

What the app writes into your trip folder is only this:

- the book, `travelbook.json`, with earlier copies of it in `versions/`;
- the PDFs and other files you export, in `exports/`;
- stickers you upload, in `stickers/`;
- friends' photos, only when you add someone's photos and press **Copy**: into the folder named there, such as `Ravi/`, with
  the small `.json` files Google Photos put beside them.

It never changes, replaces, moves or deletes a photo, neither yours nor your friend's: a photo whose name is taken gets a
number or a folder of its own. A friend's own folder is only read.

## Without internet

Once the app has started, it downloads the rest of its own files (about 6 MB, 12 MB when unpacked) and keeps them in
your browser. The start screen then says "Ready to use without internet". From then on it opens and works without a
connection: photos including HEIC, place names, fonts, stickers, PDFs and the flipbook.

- **What is stored:** only the app's own files, apart from your trips and books. Nothing about you is sent.
- **With your browser's data saver on** nothing is downloaded until you press **Keep the app on this device**.
- **New versions** are looked for when the app starts, and when you come back to it after an hour. They are used at the
  next start; with a trip open you can press **Use it now**, which keeps your book first. An open book is never reloaded
  by itself.
- **To remove it,** clear this site's data in your browser's settings. That removes trips and books kept in the
  browser too, so press **Save** in each first.
- Safari may clear it all after about a week of use without a visit; the next visit with internet downloads it again.

### Installing

The app can be installed, and then opens in its own window:

- **Chrome, Edge and Android:** press **Install app** at the bottom of the start screen, when the browser offers it.
- **iPhone and iPad:** press Share, then **Add to Home Screen**. The installed app keeps its own storage: trips made in
  Safari are not in it. Install before you make a book, or finish those trips in Safari.

It is the same app with the same limits, and it updates itself in the same way. To remove it, uninstall it as any other
app; the browser asks whether to delete its data as well.

## Browser support

- **Chrome, Edge and other Chromium browsers:** everything works. The app can write into your
  trip folder (File System Access API): `travelbook.json` is saved there, PDFs go to
  `<trip>/exports/`, and friends' photos you add are copied into a folder of theirs. [Privacy](#privacy) lists all it writes.
- **Firefox and Safari:** the folder is opened read-only, so friends' photos have to be copied into it by hand (the app says how). Save downloads `travelbook.json`, and
  the PDFs download (several at once come as one `.zip`). Until then a book is kept in your browser,
  which can clear it if you don't come back for a while. Press Save to download a copy; the words
  beside the button say whether you have one ("Not backed up", "Downloaded today at 14:05",
  "Changed since your download"). The app also asks the browser to keep what it has stored.

- **Trips on this device** (from **Choose photos**, in any browser): the browser keeps copies of the photos, and may
  clear them when the app was not opened for a while; Safari does so after about a week of use without a visit. Keep
  your own photos, and those friends gave you. **Save** downloads the book, without them. Private windows keep nothing. A phone may leave out the
  places photos were taken at; the app says so, as the route map and place names need them.
- **Photos from Google Photos**: a `.zip` is read a piece at a time and only its photos are copied into the browser,
  never the zip itself. For very large downloads unpack it on a computer and use **Open trip folder**, which copies
  nothing; keep the `.json` files beside the photos. `.tgz` files and zips with a password can't be read.

## How to use

1. On your first visit press **Make your book**. Then **Open trip folder** and choose the folder with your photos (JPG, PNG, HEIC and DNG previews).
2. **Pick**: the app suggests the best photos (sharp, well exposed, no near-duplicates). Toggle
   photos, move the target slider, and fix camera clock offsets if a camera was off. When its date was wrong, press
   **Wrong date?** and say when one photo was taken.
   - **Go through photos one by one** shows each photo large. **Keep** or **Skip** it, with a swipe (right
     keeps, left skips) or the arrow keys, and **Undo last** when it was the wrong one. Of photos that look alike you
     choose the best together (keys 1 to 9, then Enter). Skipping only leaves a photo out of the book.
   - You set how many photos you want. What you have not got to yet stays as the app picked it, so there is a whole
     book at any moment, and **Leave those out** at the end takes the app's other picks away.
   - The slider never changes a photo you kept, skipped or tapped. (In a book from before December 2026 it can't tell
     your taps from the app's picks, and says so.)
   - Photos without a date in their data, such as those sent by WhatsApp, get the day in their file
     name when it falls within the trip. They carry a small mark, and you can change the day.
   - The date in a Google Photos `.json` file is used the same way, marked **Date from Google Photos**. It is in world
     time; the app tells the local day by the photo's place, else by the photos around it, else by this device's clock.
   - Of a photo edited in Google Photos the edited copy is used. In a folder the original is still offered, under
     **Other versions**.
   - The rest are under **No date**: select one or many (Shift for a range, Ctrl+A for all) and
     put them on a day of the trip or on another date. That also picks them.
   - **Add someone's photos** adds what a friend took. Type their name and choose their folder. The app says what is in it and
     offers the photos from the days of your trip first; what you choose is copied into a folder of theirs in your trip
     folder, so the stick can go back. A photo that is in the trip already is not copied again.
     - They are not picked by themselves: press **Pick the best again**, which keeps every choice you made. On a day with
       room, each person with a good photo has at least one. (In a book from before December 2026 it keeps all picks and
       only adds.)
     - The row above the photos shows everyone's or one person's. **Camera clocks** has a friend's camera apart from yours.
     - Is a friend's folder in the trip folder already? Press **Whose?** beside it in the same place. There you also change a
       name or take it away; the photos stay.
     - If you stop, or the disk is full, what came stays; add the same folder again for the rest.
     - In a trip kept in the browser, as on a phone, choose their photos, or their folder where the browser can open one. The
       copies are kept in the browser.
3. **Crew**: add everyone on the trip, with an optional nickname, face photo and a personal
   dedication note. Each person gets their own dedication page in their copy.
4. **Build book**, then edit: drag, resize and rotate photos; edit captions and text; add stickers,
   stamps and tape; undo/redo. Save with the Save button or Ctrl+S (autosave also runs).
   - **Book style** (toolbar) changes the whole book's style, and the design, colours and photos of
     the front and back covers. Text and colours you changed by hand are kept.
   - **All pages** (toolbar, or **Page** on a phone) shows the whole book. Press a page to go to it. Drag a page to
     move it (on a phone, hold it first), or tick pages and use **Earlier**, **Later**, **Move to…**, **Duplicate**,
     **Add page** and **Delete**. A page keeps its day and heading when it moves.
   - While you drag, things catch on each other's edges and middles, and pink lines show on what. Hold Ctrl, Cmd or Alt to
     move freely, or untick **Line up** (**More** on a phone).
   - Shift + click selects several things, and so does a box drawn on empty paper, or **Select several** (under **Page**
     on a phone) and then a tap on each. **Arrange** lines them up, spaces, orders and copies them. Ctrl+C, X, V and A work too.
   - To change one page's paper, click an empty part of the page: the paper choices appear in
     the panel on the right, with a button to use the same paper on every page of that kind.
5. **Export**: choose the quality and whether to make one PDF per person and/or a plain copy.

## Printing tips

- Page sizes: A4, A5 (portrait or landscape), 8 in, 10 in and 12 in square, or a custom size.
  Ask your print shop which they offer for photo books before you choose.
- **Bleed** is 3 mm by default: each PDF page is the trim size plus bleed on every side, with the
  TrimBox and BleedBox set, so the shop can cut cleanly. Keep important content inside the
  **safe zone** (5 mm from the edge, 15 mm from the binding edge); the editor shows both.
- The page count is padded to a **multiple of 4**, as printers fold sheets of four pages.
  Page 1 is a right-hand page.
- **Print** quality resamples photos to 300 dpi at the printed size (never upscaled past the
  original pixels) at high JPEG quality. **Screen** quality uses 150 dpi: much smaller files for
  sharing on a phone, not for printing. PDFs are sRGB.
- **At home:** "Booklet to print at home" on Export makes A4, Letter, A3 or Tabloid sheets with two pages on each side.
  Print the **test sheet** first: it says whether the setting fits your printer, and what to choose if not. Print at actual
  size (100%); pages keep a white edge, as home printers can't print to the edge of the paper. Above 15 sheets, split the book.
- **A printer by name:** the rules for Prodigi and WhiteWall were read on their public pages; the day and the links are on
  screen. They may have changed: check the printer's page before you pay, look at its preview, and order one copy first. Travel Book has nothing to do
  with either. The rules are in `src/core/printers.ts`, with how to change them.
- Send the print shop the PDF as is. Text is drawn as vector outlines, so no fonts need to be
  embedded and Devanagari and other scripts print correctly.

### Screen and PDF

The editor and the PDF use the same fonts, sizes and positions, but a few things differ:

- Drop shadows under photos and the gloss on tape are drawn on screen only; the PDF is flat.
- Line breaks: the screen may also break a long caption after a hyphen, while the PDF breaks only
  at spaces (or inside a word too long for the line), so a hyphenated caption can wrap differently.
- Vertical text position can differ by a fraction of a millimetre in Chrome on Windows, which uses
  different font metrics from the PDF.

Check the exported PDF before you send it to the printer.

## Editing later

The book lives in `travelbook.json` in the trip folder, beside the photos. Open the same folder again and choose
"Continue where you left off". If you moved or renamed photos, the app relinks them by name,
size and date, and tells you about any it could not find (they show as placeholders). A friend's folder that you renamed keeps their name. To share a
book, send a friend `travelbook.json` and they open it together with their copy of the photos.

## Development

```
npm install
npm run dev      # start the dev server
npm test         # unit tests (vitest)
npm run build    # type-check and production build
npm run e2e      # browser tests (Playwright); first run: npx playwright install chromium
npm run check    # type-check + unit tests + e2e: run this before committing
```

Built with React, TypeScript and Vite. How the code is laid out:

- `src/core`: the book itself, with no browser code. The data model, page layout, the editing
  operations behind undo, the styles, and the PDF writer (pdf-lib, with HarfBuzz for text).
- `src/platform`: the browser side. Reading the trip folder, decoding JPEG, HEIC and DNG
  photos, copying friends' photos, saving, and the background workers that make thumbnails and PDFs.
- `src/ui`: the React screens. Each page is drawn once on screen (`src/ui/render`) and once in
  the PDF (`src/core/pdf`) from the same description, so the two match.
- `scripts/`: the generators for the watercolour and old-map paper textures, the app's icons and the picture shown with a
  shared link, and the part of the
  build that makes the app open without internet.
- Design notes for each feature are in `docs/superpowers/specs/`.

`tests/fixtures/make-trip.ts` regenerates the synthetic fixture trip. The e2e suite also builds
the site with `VITE_BASE=/travel-book/` and runs the whole journey from that sub-path, as GitHub
Pages serves it.

### The landing page

`src/ui/landing/` is the page, `src/ui/firstScreen.ts` decides who gets it, and `src/ui/Entry.tsx` loads the app behind
it as a part of its own: keep what these import small. The author's name and website are in
`src/ui/landing/author.ts`. After a change to the look of its first view, run `npm run build` and `npm run make-preview`
to renew `public/preview.png`. A copy published without the workflow sets `SITE_URL` to its full address, with a slash at the end.

### Opening without internet

`scripts/offline-release.ts` writes `sw.js` at the end of a build: the service worker (`src/offline/worker.ts`, which
starts with the rules it follows) with the list and the hashes of all files. `src/offline/page.ts` is the page's side.
`npm run dev` has neither. Two things to keep in mind:

- Never revert this feature, or publish a version of the site without `sw.js` at its address: withdraw it as below. The
  workflow stops when the file is missing.
- Files of `public/` get a folder name that changes with their contents: always use `publicUrl()` for them.

To take the feature back, build with `WITHDRAW_OFFLINE=1`; `0` or nothing means no (on GitHub: set the repository variable of that name to `1` and
run the workflow again). Everyone who then visits gets the app from the internet only, and what it kept of its own files
is removed; trips and books stay.

## Deploying to GitHub Pages

The workflow `.github/workflows/pages.yml` builds and publishes the site. To use it:

1. Create a repository on GitHub and push this code to its `main` branch.
2. In the repository: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Push to `main` (or run the workflow by hand); the site appears at
   `https://<you>.github.io/<repository>/`.

The build sets `VITE_BASE` from the repository name, and `SITE_URL`, which shared links show, from the owner's and the
repository's. With a domain of your own, set the repository variable `SITE_URL` to its address, with a slash at the end; a local `npm run build` works at `/`.

## Credits and licences

Travel Book is licensed under the [MIT License](LICENSE). It builds on:

| Component | Licence | Notes |
| --- | --- | --- |
| [libheif-js](https://github.com/catdad-experiments/libheif-js), with [libheif](https://github.com/strukturag/libheif) and libde265 | LGPL-3.0 | Decodes HEIC photos. Loaded only when a HEIC photo is opened, from separate files rather than the main app script: the WebAssembly (`assets/libheif-*.wasm`) and its JavaScript glue (`assets/heic-*.js`). Rebuild with another `libheif-js` version to replace them. Licence text and source links: [`public/licenses/LGPL-3.0.txt`](public/licenses/LGPL-3.0.txt), [`public/licenses/SOURCES.txt`](public/licenses/SOURCES.txt). |
| [pdf-lib](https://github.com/Hopding/pdf-lib) | MIT | Writes the PDFs. |
| [harfbuzzjs](https://github.com/harfbuzz/harfbuzzjs) (HarfBuzz) | MIT (HarfBuzz: "Old MIT") | Shapes text, including Devanagari. |
| [exifr](https://github.com/MikeKovarik/exifr) | MIT | Reads photo dates and orientation. |
| [fflate](https://github.com/101arrowz/fflate) | MIT | Builds the `.zip` download. |
| [idb-keyval](https://github.com/jakearchibald/idb-keyval) | Apache-2.0 | Browser-side autosave. |
| [React](https://react.dev) | MIT | User interface. |
| [Twemoji](https://github.com/jdecked/twemoji) graphics | CC-BY 4.0 | Stickers. |
| [Caveat](https://fonts.google.com/specimen/Caveat) and [Kalam](https://fonts.google.com/specimen/Kalam) | SIL OFL 1.1 | Handwriting fonts. |
| [Patrick Hand](https://fonts.google.com/specimen/Patrick+Hand), [Shadows Into Light](https://fonts.google.com/specimen/Shadows+Into+Light), [Amatic SC](https://fonts.google.com/specimen/Amatic+SC), [Playfair Display](https://fonts.google.com/specimen/Playfair+Display), [Nunito](https://fonts.google.com/specimen/Nunito) | SIL OFL 1.1 | Fonts for the book styles. |
| [Special Elite](https://fonts.google.com/specimen/Special+Elite) | Apache-2.0 | Stamp font. |
| [tz database](https://www.iana.org/time-zones) | Public domain | Places of the time zones, for the local day of photos from Google Photos. |
| [pillow-heif](https://github.com/bigcat88/pillow_heif) test image | BSD-3-Clause | One HEIC test fixture. |

Sticker attribution: emoji graphics © 2019-present Twitter, Inc. and other contributors, and
© 2024-present jdecked and other contributors, licensed under
[CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/); unmodified.
The app links to the same credits (`public/licenses/THIRD-PARTY.md`) from "Credits & licences" (start screen and editor navigation).
Details: `public/stickers/CREDITS.md`, `public/fonts/CREDITS.md`, `tests/fixtures/CREDITS.md`.
