# Cover styles for the front and back — design

Outline picked 2026-12-22 ("The full set"). Awaiting approval of this document.

## Intent

The owner asked for plain colours on both covers, for the back cover to be as changeable as the front, and for more
cover styles that work on either side. Today the front has four designs (Kraft, Cloth, Photo, Illustrated). The back
copies the front and has no design of its own; a photo front always gets a dark grey back.

## Goals

- Six new designs: Plain colour, Colour and photo, Framed photo, Round photo, Photo collage, Pattern.
- The front and the back each choose from all ten designs. The back follows the front until the owner chooses.
- Any colour, with 16 ready-made ones and up to five taken from the cover photo.
- Words on a cover stay readable on every colour without the owner thinking about it.
- What the designs put on a cover are ordinary photos and texts, so the editor, crop, filters, undo, print check, PDF,
  flipbook and spread images work on them as they do now.

## Non-goals

- Foil, cut-outs and embossing: a print shop does these, not a PDF.
- One photo running across back, spine and front. It would only join up in the print-shop cover file.
- A separate spine colour. A different back for each personal copy.
- Photos reaching into a hardcover's wrap. As today, the wrap beyond the bleed shows the cover's plain colour.
- Changing the saved format version. It stays `version: 1`; every new field is optional.

## Anti-goals

- A book made before this looks different when opened, exported or restyled without choosing something new.
- Losing work: trying designs one after another must bring back the cover photo and never touch what the owner added.
- A cover with an empty photo slot, or words over a busy photo without a band behind them.

## Approaches

1. **Paper colour plus ordinary photo elements (chosen).** A design sets the page's paper and places photos and texts
   with roles. Only the pattern needs new drawing code, and everything stays editable.
2. **Fixed templates drawn by the renderers.** Exact, but every design needs matching code on screen and in the PDF,
   and the owner can't move anything. Rejected.
3. **Only colours and a separate back now, designs later.** Offered as the smaller choice; the owner chose the full
   set.

## 1. The designs

Sizes are fractions of the trim (`W` × `H`) unless they say safe box (`s`). "Text block" is the title, then the dates.
Photos marked *to the bleed* run off the page by the book's bleed on the outer edges they touch, spine edge included.

| Design (id) | Front | Title places |
|---|---|---|
| Kraft (`kraft`), Cloth (`cloth`) | As today; Cloth may use any colour | Top, Bottom |
| Illustrated (`illustrated`) | As today | Top |
| Photo (`photo`) | As today: photo over the page, dark band behind the words | Top, Middle, Bottom |
| Plain colour (`plain`) | The colour, text block, no photo | Top, Middle, Bottom |
| Colour and photo (`split`) | Photo over 62% of `H`, to the bleed; the colour and text block in the rest | Top, Bottom |
| Framed photo (`framed`) | Photo, frame `none`, centred across, 76% of `W` wide and 58% of `H` high, colour all round | Top, Bottom |
| Round photo (`window`) | Photo, frame `round`, a circle as wide as the smaller of 66% of `W` and 56% of `H` | Top, Bottom |
| Photo collage (`collage`) | 2 to 4 photos with 3 mm gaps of colour over 62% of `H`, to the bleed. 2: side by side. 3: one wide above two, the wide one 58% of the height. 4: two by two | Top, Bottom |
| Pattern (`pattern`) | The colour with a pattern, text block, no photo | Top, Middle, Bottom |

- **Title place** says where the text block goes; the photo takes the other end. The default is Top, except Middle for
  Plain colour and Pattern, and Bottom for Colour and photo, Framed, Round and Collage. Each design remembers nothing:
  changing design keeps the title place if the new design has it, else uses its default.
- **Title size:** alone on the page the title is 1.4 times its usual size; beside a photo it grows as far as the page has
  room, to the same size on A4 portrait. The dates grow a quarter as much. A title that would end in a short last line
  gets a narrower box in the six new designs, so that its lines are more even.
- **New words:** a title or dates still as big and where the app put them are fitted again when their words change (a
  rename, typing on the page, another language), in the same undo step, on the page they were laid out for. Words the
  owner sized, moved or widened stay. The old designs with the title at Top never fit it, as before. Choosing a design
  again also fits a title that was saved before this and does not fit its place.
- **Photo band:** the dark band keeps today's opacity and height. At Bottom it covers the same share at the foot; at
  Middle it is centred.
- **Old designs with a new title place:** at Top, Kraft, Cloth and Photo are exactly as today. Kraft and Cloth at Bottom
  put the polaroid above the text block, and the app's untouched corner stickers move to the top corners.
- **Patterns:** `contours` (map contour lines), `stripes` (horizontal, 12 mm bands), `dots` (3 mm dots on a 12 mm grid,
  alternate rows shifted by half). Drawn in the colour blended up to 14% towards its text colour, less where that
  would bring the words under 4.5:1 against the pattern; if less than 10% is left, blended 14% away from the text colour.
  Contours are generated by one shared, seeded function (the same lines for every book), drawn as vector lines on
  screen and in the PDF.
- **Corner stickers:** the two stickers a build puts on the cover belong to the four old designs. The new designs are
  built without them. Switching to a new design takes them away only if they are exactly as the app placed them, and
  switching back brings them back only if the app took them away.
- **Words added per copy** ("Anna's copy") and per volume ("Volume 2 · Days 7–12") are added only at export, and the
  book can't know they are coming. So the new designs, and the old ones at Middle or Bottom, always keep room for both
  lines after the dates: name first, then volume. At Top the old designs keep today's places.
- **"Use on all photos":** frames skip the photos the six new designs place, since a frame would break the design; filters
  still apply to them. A saved look's frame and filter skip every photo a cover design places.

## 2. Colours

- **Ready-made:** White `#ffffff`, Cream `#f6efe0`, Sand `#e3d3b4`, Blush `#efc9c0`, Butter `#f3d98b`, Sage `#b9c8ab`,
  Sky `#b5d3e2`, Lilac `#cfc4e0`, Terracotta `#a84f32`, Mustard `#8a6d29`, Teal `#1f6b6b`, Olive `#5c6638`,
  Navy `#2c3e5c`, Burgundy `#6e2a35`, Forest `#2f4f3a`, Charcoal `#3a3a3c`.
- **From your photo:** up to five clearly different colours worked out on the computer from that side's cover photo.
  Hidden when there is no photo or it can't be read.
- **Any colour:** the browser's colour box. Dragging in it shows live but makes one undo step.
- Cloth offers its six colours, then the same three groups, with Ready-made leaving out the five that are cloth colours
  too, so one colour has one tick. Kraft, Photo and Illustrated have no colour.
- A first switch to a colour design starts from the cloth colour when the cover has one, else Navy. Later switches
  between colour designs keep the colour.
- **Text colour:** on a colour design, the style's ink or the app's cream, whichever contrasts more with the colour; if
  neither reaches 4.5:1, black or white, whichever contrasts more (one of them always reaches it). Kraft, Photo, Illustrated and the
  six old cloth colours keep today's text colours. Changing the colour moves only words still in the app's colour.
- **Very dark colours** (relative luminance under 0.06) show a hint under the colours: "Large dark areas can print
  streaky and show scratches. A test print helps." It never blocks anything.

## 3. Which photos

- The front keeps one **cover photo**, as today. Choosing a design without a photo remembers it, with its crop,
  filter and brightening, so a design with one brings them back. The frame and position come from the design. The same
  goes for a collage's photos and the back's.
- Collage starts with the cover photo and then the trip's best moments, 3 photos (2 if there are only two). A count of
  2, 3 or 4 and a button per photo let the owner change them. Fewer than 2 photos in the book disables Collage; no photo
  disables every photo design, with today's tooltip wording.
- The back has its own **back cover photo**. It starts as the best moment that is not on the front (else the cover
  photo).
- The per-person cover photo of a personal copy replaces the front's cover photo in every design that shows one, the
  first photo in a collage. In Plain colour and Pattern it has no effect, and the Crew screen says so: "This cover has
  no photo."
- Rebuild layout keeps every cover choice, and now also the photos the owner chose (today it always takes the first
  photo of day one). `photoIds` is written only when the owner picks. In an older book, a cover photo that differs from
  the automatic one counts as chosen. A chosen photo no longer in the book is replaced by the automatic one.
- If a book ends up without enough photos (a saved look, or photos removed before a rebuild), Collage becomes Framed
  photo, a colour design with a photo becomes Plain colour in the same colour, and Photo becomes Kraft, as today.

## 4. The back cover

- **Same as front** is the first choice and the default. It gives what the back shows today for the four old designs
  (kraft, the same cloth, dark grey, cream). For the new ones it gives the same colour, and for Pattern the same pattern.
- Choosing a design gives the back its own design, colour, pattern and photos. Later changes to the front or the book
  style leave that choice alone. Choosing Same as front again goes back to following.
- The back's photos sit at the top and its words below: Colour and photo and Collage take 50% of `H`; Framed is 76% of
  `W` by 42% of `H`; Round is 44% of the smaller side. Photo has the dark band over the lower 45%, at 60% so that small words
  read over a white photo. Illustrated draws the
  picture at the foot, and the words sit in the top third. The back has no title and no title place.
- **What's on it:** a tick box each for Blurb, Photos, Trip facts, Barcode and year, "Until the next trip" and
  "Made with Travel Book". A box is ticked when that part is on the page. Unticking removes that part; ticking adds it
  back in its usual place. Nothing else on the back moves or changes, edited wording included. The book saves only what the owner unticked: a
  rebuild, Fill and Refill make every part that was not unticked, so a part deleted by hand comes back then, as today,
  and Fill works on an empty back.
- The parts are laid out in the design's free area, with a place kept for every part whether ticked or not, so parts
  never overlap when one comes back: the blurb, the photo strip, the trip facts, then the closing row. A part that has
  no room or no content (no facts known, no photos) is greyed out with the reason: "No room with this design", "All your
  photos are already on the covers" (Photos, when the covers show every photo the strip could use) or "Nothing to show
  yet".
- The small photo strip starts unticked when the back's own design shows a photo. A strip the owner edited (a photo
  swapped, captioned, cropped, coloured, turned or moved) is kept where the design has room for it. Where there is none
  it is put away whole, as the owner left it, and comes back with a design that has room, or when ticked; it is never
  drawn over a photo. Filters, frames and brightening set for the whole book, fewer or more photos, and photos whose
  size isn't known are not edits of the strip. Whole-book frames and filters reach a strip that is put away too.
- Under a photo the strip is shown in an even row. A photo the owner moved within it gets its place back with a design
  that leaves the whole page.
- Photos the owner deletes from a design that shows the strip do not return with another design; ticking Photos brings
  them back.
- A strip that is put away survives a change of the page size and its rebuild. On the new page it comes back inside the
  safe area, moved as a group, and made smaller if the page is, with the owner's arrangement within it kept.
- Changing the back's design moves the parts the app made to the new free area and recolours them. Wording, fonts and
  colours the owner changed are kept. A line the owner moved, turned or resized stays where it is, and so do things the
  owner added. An untouched line the new design has no room for goes, and comes back with a design that has room.
  When the page size or a margin changes without laying the back out again, the book notes the page the back was laid
  out for, also for a back that follows the front, and a part ticked after that notes its own. So the app's lines are
  still told from the owner's. A book whose page was changed by an older version has no such note, and there the page is
  worked out from the lines as far as they show it.
- A change of only the front, the book style, the language or a colour never moves or removes anything on the back.
- A line stays known as its part whatever its words, language, size or place. The Barcode and year box is ticked while
  the bars or the year the app made are there. With only a year the owner re-worded it is not ticked, and ticking puts
  the bars beside that year. Unticking removes the bars and the year, as with every other part.
- Choosing a design when the page size or a margin has changed since the back was laid out lays it out again, also when it
  is the design the back shows already. Lines the owner moved stay, and a moved photo stays as far out of its place.
- Otherwise choosing the design a back already has puts right a page that does not match it (from a damaged file), and
  changes nothing else.
- **Refill the back cover** stays, now under the tick boxes, and leaves out only the unticked parts.
- The spine keeps today's rule: the back's colour, or the front's when the back is a photo.
  With Photo chosen for the back that is the colour the front shows, dark grey when both are photos; a photo put on the
  back by hand keeps today's spine.

## 5. Where the controls are

The Book style panel's Cover section becomes **Front cover** and **Back cover**, each with the same controls in this
order: Design, Colour, Pattern or Illustration, Title place (front), photo buttons, What's on it (back). Only the
controls the chosen design uses are shown. The design tiles show the design itself with the book's colour and photo.
"Open Book style" on a cover page opens the panel at that cover's section and shows that page behind it. Using a control
of either section turns to that cover, and the panel moves to the side that leaves the page in view.

Order of designs: Kraft, Cloth, Plain colour, Photo, Colour and photo, Framed photo, Round photo, Photo collage,
Pattern, Illustrated.

Every choice is one undo step. A design change keeps a "before the style" version, as today (at most one every two
minutes).

## 6. Book styles, saved looks and files

- Choosing a book style sets the front to that style's cover design, as today, with its default title place. A back with
  its own design keeps it; one that follows the front changes with it.
- A saved look carries both covers' design, colour, pattern, title place and the back's ticked parts, never the photos.
  Using it sets both covers, "Same as front" included. A look saved before this says nothing about the back, so a back
  with its own design keeps it.
- A part is unticked in a look when the owner unticked it or deleted it from the page. The strip beside a photo of the
  back's own is carried as a tick of its own. A look that leaves a part out takes only what is as the app made it: a line
  the owner re-worded, moved or coloured stays and stays ticked, and an edited strip is put away, to come back when ticked.
- Using a look whose cover design and title place the book has already lays nothing out again (a collage with another number of photos is laid out again): a title or photo the owner
  moved stays where it is, and only the colours, pattern and ticks change.
- A paper the owner put on a cover stays when the look has the design that cover has already, and so does the cover's own
  colour. Its words get a colour that reads on that paper when the design's does not, until the paper goes; on a photo
  they keep the one they had.
- A look in another language changes the language first, so the parts are ticked by the words the book gets.
- New saved fields: on `book.cover`, `color`, `pattern`, `titleAt`, `photoIds`; and `book.backCover` with the same fields
  plus `design`, `illustration`, `clothColor` and `off` (parts unticked); the remembered photo settings; and a mark that the app took the corner
  stickers away. A page carries its pattern as it carries its
  illustration. Unknown or damaged values are dropped one by one on opening, and the book still opens.
- The new controls are in English, like the rest of the app. No new words are printed in the book.

## Calls I made

- The 16 colours; the hint at 0.06; the 4.5:1 limit; the 14% pattern strength.
- The layout sizes in sections 1 and 4 are starting values, to be tuned by eye on 8 in square, A4 portrait and A4
  landscape without another approval.
- The back keeps its own choice when the book style changes.
- Settled after a builder's check: room for the copy and volume lines is always kept; unticking is what is saved, not
  absence; older looks leave the back alone; frames for all photos skip the new cover photos.
- No wraparound photo and no spine colour in this project; both can follow.

## Left to the builder

- File layout, function names, and how text colour rules reach the code that asks for a role's default colour.
- How photo colours are worked out, as long as it runs off the main thread or takes under 100 ms, and gives the same
  answer each time.
- How app-made back parts are told apart in older books, whose texts carry no record of what they said.

## Checks before it is done

- Old books, one per old design: every page's drawing is the same before and after, on screen and in the PDF.
- Every design on front and back, in all three page sizes and four book styles: words inside the safe box, not over a
  photo without a band, contrast at least 4.5:1 on colour designs.
- Personal copies, volumes, print-shop cover, flipbook and print check with each new design.
- Screenshots of all ten designs on both sides, looked at by eye, on screen and from the PDF.
