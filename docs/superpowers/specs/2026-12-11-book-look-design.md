# Travel Book: the book's look (covers, paper, styles, fonts)

Date: 2026-12-11. Status: approved 2026-12-11 (font download approved).

This is project 1 of 7 in the customisation work. The research and the order are in the conversation of 2026-12-11.
The owner asked for all 12 ideas, built one project at a time, and handed the design calls to Claude. Every
decision below marked **Call** is Claude's and the owner can overturn it.

## Intent

Every book made today looks the same: a brown kraft cover with a tilted polaroid, and cream lined pages. People
using photo-book and journal apps expect to make the book look like theirs. They choose the cover, the paper and
the lettering, and usually start from a ready-made style. This project gives the book's look that range of choice
without losing what makes the app good: it is quick to use, it is private (nothing leaves the computer), and the
PDF matches the screen.

## Goals

1. **Cover designs.** Pick one of four:
   - Kraft (today's cover).
   - Cloth, in one of 6 colours.
   - Full photo: one trip photo covers the whole cover.
   - Illustrated: one of 6 bundled travel illustrations.

   The title and dates stay editable text, and the font and colour of the title can be changed.
2. **Page paper.** Each page can use any of these:
   - lined
   - dotted
   - grid
   - plain
   - kraft
   - cloth
   - watercolour wash
   - old-map paper
   - one of the trip's own photos (faded so writing stays readable)

   Lined, dotted, grid and plain come in several paper tints. The paper can be set on one page or applied to
   every page of the same kind in one step.
3. **Whole-book styles.** One click restyles the book: Diary (today), Minimal, Vintage and Scrapbook. A style
   sets the cover design, the paper for each kind of page, the fonts and ink colour of the generated text, and the
   colours of tape and stamps.
4. **More fonts.** Five more bundled fonts, so there are 8 in all. They work offline and print the same as on
   screen.

## Non-goals

- Uploading images from outside the trip folder as paper or cover art. Trip photos cover the "my own image" need.
  (**Call:** this avoids a second upload and storage path. User stickers already cover outside images.)
- Picking an illustration automatically from photo locations. The user picks one.
- New page layouts, photo frames, filters, new element types or per-person covers. Those are later projects.
- Changing the page size or the export options.

## Anti-goals (failure even if it "works")

- The PDF looks different from the editor: a different paper, a missing texture, or a different font.
- Applying a style silently destroys the user's own work. User-written text, user-placed elements, and colours
  the user changed by hand must survive. Every style change is one undo step.
- Anything is fetched from the network. Fonts, textures and illustrations are bundled, and the CSP stays self-only.
- Older saved projects stop opening, or now open looking different.
- Third-party art or fonts with unclear licences. Fonts are OFL. Textures and illustrations are made for this
  project.

## Constraints

- Every page is drawn twice: by `src/ui/render/*` on screen and by `src/core/pdf/*` in the PDF. Shared values live in
  `src/core/style.ts`. Each new paper, cover and font must work in both and match.
- PDF text is HarfBuzz-shaped vector outlines (`src/core/pdf/text.ts`), so any TTF works without being embedded.
  Kalam stays the Devanagari fallback for every font.
- The PDF SVG reader (`src/core/pdf/svg.ts`) understands only filled path, circle, ellipse, rect and group shapes,
  with no opacity.
- Saved projects are validated strictly by `src/core/serialize.ts` (`version: 1`, known keys and values only).
- **Downloading the five font files from the google/fonts repository needs the owner's go-ahead** before the
  build step that adds them.

## Approaches considered

**What the user controls**
- A. Styles only: one click picks a whole look, with no per-page control. Simple, but too limiting ("I want just the
  map pages on old-map paper").
- B. Everything per page: no styles, every page set by hand. Flexible, but slow for a 40-page book and easy to make
  messy.
- **C. Styles as a starting point, plus per-page paper and a cover picker (chosen).** One click gets a coherent look,
  and individual pages can still differ. Mixbook and Journi work this way.

**How the rich papers and illustrations are drawn**
- Procedural code (gradients and noise) in both CSS and PDF. It is hard to make the two match exactly.
- **Bundled files (chosen).** Simple patterns (lined, dotted, grid, cloth weave) stay as code, like the ruled lines
  today. Watercolour and old-map papers are bundled JPG textures. Illustrations are bundled SVGs kept inside the
  subset the PDF SVG reader understands, so they stay sharp in print. The same file is used on screen and in the
  PDF, so they match.

## Design

### Data (stays `version: 1`, additive only)

- `Page.background` grows to
  `'lined' | 'dotted' | 'grid' | 'plain' | 'kraft' | 'cloth' | 'watercolour' | 'map' | 'photo'`.
- New optional `Page` fields:
  - `paperColor?: string`, a hex colour for the kinds that take a tint: lined, dotted, grid, plain and cloth.
    Missing means today's colour for that kind.
  - `bgPhotoId?: string`, the photo when the background is `'photo'`.
  - `bgFade?: number`, a 0–1 white wash over a photo background. Default 0.35 on content pages.
- New optional `Book` fields:
  - `cover?: { design: 'kraft' | 'cloth' | 'photo' | 'illustrated'; illustration?: IllustrationId }`. Missing means
    kraft. A cloth cover's colour is the cover page's `paperColor`, and a photo cover's photo is its `bgPhotoId`.
- `Book.theme` grows to `'diary' | 'minimal' | 'vintage' | 'scrapbook'`.
- `FontId` adds `'patrick-hand' | 'shadows' | 'amatic' | 'playfair' | 'nunito'`.
- `serialize.ts` accepts the new values and the optional fields. A project with none of them loads and looks exactly
  as before.

### Fonts

Add Patrick Hand, Shadows Into Light, Amatic SC (bold), Playfair Display and Nunito. All are OFL TTFs from
google/fonts, saved in `public/fonts/` with their licence files, and listed in `CREDITS.md` and the in-app credits.
Each is added to `FONT_STACK` / `FONT_LABEL` (Kalam as fallback) and to the PDF font loading. The Inspector's font
list then shows all 8, each name written in its own font.

### Papers

- **Lined:** as today.
- **Dotted:** dots on the 8 mm pitch.
- **Grid:** 8 mm squares.
- **Cloth:** a fine crosshatch weave in a darker shade of the tint.

These four are drawn as code in both renderers, the same way the ruled lines are, with colours pre-blended so
they stay opaque in the PDF.

- **Tints** for lined, dotted, grid and plain: cream (today), white, pale blue, pale green, blush and grey.
- **Cloth colours:** navy, forest, burgundy, mustard, charcoal and sand.
- **Kraft:** as today.
- **Watercolour and old-map:** bundled JPGs, cover-fitted over the bleed box. The old-map paper includes faint
  contour lines and a compass mark.
- **Photo:** a trip photo cover-fitted over the bleed box, with the fade drawn as a translucent white rectangle on
  top. pdf-lib supports opacity on rectangles.

The PDF uses the print-quality photo, as photo elements do.

### Covers

Switching the cover design re-lays out the cover page. It keeps the title and dates text elements (with any edits
to their wording, font, size and colour), the chosen hero photo and any elements the user added.

- **Kraft:** today's layout. A tilted polaroid of the hero, with tape and two stickers.
- **Cloth:** the cloth paper in the chosen colour. The title and dates sit in cream directly on the cloth, and a
  small polaroid of the hero sits below. (**Call** made while planning: there is no label panel, because a panel
  would need a new kind of element.)
- **Photo:** the hero photo fills the cover (background `'photo'`, no fade). A dark band holds the title and dates,
  which change to cream. There is no polaroid. The band is part of the cover's background drawing, not an element:
  black at 35% opacity over the top 32% of the trim.
- **Illustrated:** cream paper with the chosen illustration filling the lower two thirds. The title and dates sit
  above it in ink.

The six illustrations are mountains, beach, city, forest, desert and snow. They are flat-colour SVGs drawn for this
project.

The back cover always matches the front: the same paper and colour, with no content.

### Styles

A style is a table in `style.ts`. Applying one is a single undo step that sets:

- the cover design
- the paper (and tint) of each page kind
- the font and colour of the generated text
- the tape and stamp colours on pages

| Style | Cover | Content and notes paper | Crew and dedication paper | Heading font | Body font | Ink | Tape | Stamps |
|---|---|---|---|---|---|---|---|---|
| Diary | kraft | lined cream | lined cream | Caveat | Kalam | today's | yellow | red |
| Minimal | cloth charcoal | plain white | plain white | Playfair Display | Nunito | near-black | pale grey | charcoal |
| Vintage | kraft | old-map | lined cream | Special Elite | Special Elite | sepia | tan | dark red |
| Scrapbook | illustrated (mountains) | dotted cream | grid cream | Amatic SC | Patrick Hand | ink blue | mixed brights | teal |

Heading text means the roles title, day-heading, crew-name and dedication-name. Body text means dates, crew-nickname,
dedication-note and dedication-signature.

What a style changes and what it leaves alone:

- **Text with a role** (the generated text) gets the style's font and colour, unless the user changed that
  element's font or colour by hand. Hand-changed means it differs from the old style's value for that role.
- **Text without a role** (added by the user) is left alone.
- **Tape and stamps** whose colour is still the old style's colour get the new style's colour. Hand-picked colours
  stay. Scrapbook's "mixed brights" picks from 4 colours, chosen per element from a hash of its id, so it is stable.
- **Pages whose paper the user set by hand** keep it. A page counts as set by hand when its paper differs from the
  old style's paper for its kind.
- **New text, tape and stamps** added from the toolbar use the current style's defaults.
- `autoLayout` uses the book's style, so a re-laid-out book stays in its style.

### Where it lives in the editor

- **A "Book style" button in the editor toolbar** opens a panel (the shared Modal). It has two parts:
  - The 4 styles as small rendered previews of the cover and a content page. Clicking one applies it.
  - The cover picker: design, cloth colour, illustration and cover photo.

  Changes show live behind the panel, and undo works as usual.
- **The Inspector with no element selected** shows a "Page" section for the active page:
  - paper type as swatches
  - tint or cloth colour
  - for a photo background: Choose photo (the existing PhotoPicker) and a Fade slider
  - an "Use on all *content* pages" button, naming the page kind

### Details settled after the builder check (all **Calls**)

1. **Style defaults depend on the style and the cover design.** Defaults are a `(style, cover design, role)` table,
   because title and dates are cream on kraft and photo covers but ink on cloth labels and illustrated covers.
   `Book.theme` records the current style. Old books are `'diary'` with a kraft cover. Text counts as hand-changed
   when its font or colour differs from what the current `(style, cover)` pair would give. Changing the style or
   the cover design recolours generated text that has not been hand-changed.
2. **A full re-layout (`autoLayout`, run from Pick) builds pages with the style's papers.** It does not keep
   per-page paper, just as it does not keep per-page edits today. `Book.theme` and `Book.cover` are book-level, so
   they survive it.
3. **The cover photo has one source: the hero.**
   - On the photo cover, the `cover-hero` element is removed and its photo id becomes the cover page's
     `bgPhotoId`.
   - Switching to another design recreates the hero polaroid from `bgPhotoId`.
   - "Cover photo" in the picker changes whichever of the two is in use.
4. **The back page is written into the data when the cover changes**, so the renderers stay simple:
   - Kraft cover: the back is kraft.
   - Cloth cover: the back is cloth in the same colour.
   - Photo cover: the back is plain charcoal.
   - Illustrated cover: the back is plain cream.
5. **An illustration is a page background layer, not an element.**
   - It uses a new optional field, `Page.illustration?: IllustrationId`, drawn above the paper and below the
     elements, filling the lower two thirds of the trim.
   - On screen it is an `<img>` of the bundled SVG. In the PDF it goes through `svg.ts`, so the SVGs must stay inside
     that subset.
   - It is used only by the illustrated cover. The UI offers it nowhere else.
6. **Pages set with "Use on all … pages" count as hand-set.** A later style change leaves them alone, which is
   intended. Notes is its own kind and gets the same paper as content in every style.
7. **A photo background whose photo is gone** falls back to plain paper in the page's tint, on screen and in the
   PDF. The Inspector shows "Photo missing — choose another".
8. **Per-font size factors.** `style.ts` has `FONT_SCALE` per font (for example, Amatic SC is condensed, so about
   1.25). When a style changes the font of generated text, it scales `sizePt` by `new / old` so headings keep their
   visual size. The builder tunes the factors by eye.
9. **Fonts may land after papers.** If the font download go-ahead comes late, the papers, covers and styles can be
   built first. Styles then fall back to existing fonts until the files arrive.

## Left to the builder

- Exact tint and colour hex values, and the size of the dot and grid lines. Match the existing warm palette, and
  keep ink readable on every tint (contrast at least 4.5:1 with that style's ink).
- How the JPG textures and SVG illustrations are produced. A deterministic script in the repo is preferred, so they
  can be regenerated and carry no licence questions. Keep each texture under 300 KB.
- The panel's internal layout, preview rendering (scaled `PageView` is fine) and keyboard handling, following the
  existing kit and the accessibility level of the UI refresh.
- Splitting the work into tasks. Fonts and papers can land before styles and covers.
- Test coverage. Every paper and cover needs a screen and PDF check, alongside the existing PDF tests, plus loading
  an old project unchanged.
