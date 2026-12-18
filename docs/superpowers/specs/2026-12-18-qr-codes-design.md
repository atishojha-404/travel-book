# QR codes for videos and albums — design

Roadmap 2, project 12 (idea #6 in `docs/ideas/2026-12-14-next-features.md`). Outline approved 2026-12-18, including
installing `jsQR` as a test-only dependency.

## Why

Videos are a big part of a trip and cannot go on paper. Today the pick screen lists them dimmed with "videos are not
used in the book". A QR code on the page lets someone holding the printed book point a phone at it and open the video
or album the owner uploaded somewhere (YouTube, Google Photos, iCloud…). The app stays offline: it draws the code from
the pasted link and never opens, checks or shortens it.

## Goals

- An "Add QR code" control in the editor that asks for a link and a caption and places a QR code on the page.
- The code is generated in the app, offline, with no new runtime dependency.
- It prints as crisp vector squares in the PDF and draws the same way in the editor.
- It scans reliably when printed: always dark modules on a white square with a quiet zone, whatever the paper.
- The print check warns when it is too small to scan, across the fold, or near the edge.

## Non-goals

- Uploading videos, hosting, link shorteners, previews of the link, or checking that it works (all need the network).
- QR codes for anything but `http://` and `https://` links (no Wi-Fi, contact or text codes).
- Coloured or logo-decorated codes.
- Placing codes automatically during Build.

## Anti-goals

- A code that looks fine but does not scan. Every generated code must decode back to the exact link.
- Any network request, any new runtime dependency, or the link leaving the device except inside the user's own saved
  book and PDF.

## Approaches

1. **Write the QR encoder in the app (chosen).** A standard encoder in byte mode is a few hundred lines (Reed–Solomon
   over GF(256), mask choice by the standard penalty rules, format and version bits). No new runtime dependency, which
   suits the privacy-first, self-only CSP app. Correctness is proved in tests by decoding with `jsQR`.
2. **Add a QR library** (e.g. `qrcode-generator`). Less code, but a new runtime dependency from the internet for a
   small, well-defined algorithm.
3. **Draw the code as an image** (canvas → PNG). Would blur at print resolution or need a huge image; vector squares
   are sharper and smaller.

## Design

### The encoder — `src/core/qr.ts`

- `qrMatrix(text: string): boolean[][] | null` — the module grid (true = dark), without the quiet zone.
- Byte mode, UTF-8 bytes, error correction level **M**, versions **1–10**, the smallest version that fits. Returns
  `null` when the text does not fit version 10-M (213 bytes).
- Mask chosen by the standard penalty score; format and version information as in ISO/IEC 18004.
- Pure, deterministic, no DOM.

### Links

- Accepted: trimmed text that starts with `http://` or `https://` (case-insensitive), has no spaces or control
  characters, and is at most **200 characters** (keeps codes at or below version 10 and easy to scan).
- Anything else is refused in the add/edit field with: `Paste a link that starts with https:// (200 characters at
  most).`

### The element

New element type in `src/core/model.ts`:

`{ id; type: 'qr'; box: Box; rotation: number; url: string; caption?: string }`

- The box is square for the code; the caption, when present, is drawn under the code inside the box, so the box is
  taller than wide. The code part is a square of side `box.w`; the caption takes the rest of the height.
- Serialize: `qr` is a known element type; it is dropped when `url` is not a valid link by the rule above, and a
  non-string `caption` is dropped.
- Drawing (editor and PDF, same geometry): a white rounded-corner card filling the whole box. The top square of side
  `box.w` holds the code with a quiet zone of **4 modules** on every side; modules in `#1a1a1a`. The caption is centred
  in the 6 mm strip under it, on the white card, in the style's body font at 9 pt in `#1a1a1a`, one line, cut with an
  ellipsis to fit (small width differences between editor and PDF are accepted).
- The PDF draws each run of dark modules in a row as one rectangle (no gaps between neighbours) so the code prints
  solid.
- If `qrMatrix` ever returns null (it should not, since serialize drops such links), the editor and PDF draw the white
  card with a small grey cross.

### Adding and editing

- Editor: an **Add QR code** button next to "Add stamp". It opens a small form with **Link** and **Caption** (default
  `Scan to watch`, up to 40 characters) and the note: `Anyone holding the printed book can open this link.` Add is
  disabled until the link is valid.
- New code: 30 mm wide or more (see "Default size from the code" below); the box is 6 mm taller with a caption. Centred on
  the page view like other added items, rotation 0. Adding or removing a caption later grows or shrinks the box height
  by 6 mm.
- Inspector for a selected code: Link and Caption fields (same rules; an invalid link is not saved and shows the
  message). Resize keeps the code square: width and height of the code part change together.
- Undo, copy/paste, delete, personal copies and volumes treat it like any other element.

### Pick screen

The videos note changes from `Video: videos are not used in the book` to
`Video: not used in the book — add a QR code to link to it instead`.

### Print check

- **tiny** (warn): a module smaller than 0.5 mm (`box.w / (modules + 8) < 0.5`). Message:
  `This QR code is too small to scan reliably; make it at least <N> mm wide.` with N rounded up.
- **fold** and **edge**: the same rules as other elements (a code across the fold or outside the safe area).
- In messages the element is called `A QR code`.

### Restyle and looks

Restyle leaves codes alone (they are always near-black on white). The caption follows the style's body font at draw
time, so it needs no restyle step.

## Testing

- `tests/unit/qr.test.ts`: known short links decode back exactly with `jsQR` across every version 1–10 (lengths chosen
  to hit each), including UTF-8 and the 200-character cap; null above 213 bytes; the version chosen is the smallest
  that fits.
- Unit tests for the link rule, serialize, the PDF/editor geometry (module size, quiet zone, caption area), and the
  print-check rules.
- One Playwright test: add a QR code in the editor with a link and caption, see it on the page, export, and find it in
  the PDF (the drawn rectangles), or check the rendered page with `jsQR` from a screenshot.

## Left to the builder

- Exact Reed–Solomon and mask code structure, file layout inside `src/core/qr.ts`.
- Where the form lives (a small dialog like other editor dialogs).
- How the editor renders modules (SVG `path` is expected).

## Calls after the builder check

- **Link rule, one place.** A link is valid when it is trimmed, starts with `http://` or `https://`, has no spaces or
  control characters, is at most 200 characters, **and** `qrMatrix` can encode it (UTF-8 at most 213 bytes). The same
  function is used by the add form, the Inspector and serialize, which drops a `qr` element with an invalid link. So
  every saved code can be drawn; there is no "missing" print check.
- **Box rule.** The code part is always `box.w` square. `box.h = box.w + 6` when there is a caption, else `box.h =
  box.w`. An empty or blank caption is stored as no caption. Serialize normalises `h` to this rule. Resizing a code
  changes the width only and keeps the rule (any corner; the top-left stays put when the caption is added or removed).
  Minimum width **15 mm**.
- **Default size from the code.** A new code is `max(30, ceil((modules + 8) × 0.6))` mm wide, so its modules are at
  least 0.6 mm and it never warns on creation (a 200-character link gives 39 mm). The tiny message's N is
  `ceil((modules + 8) × 0.5)`.
- **The caption sits on the white card**, in `#1a1a1a`, so it reads on any paper or photo background.
- **Shared copies.** Personal copies are prints of the book and include codes like any element. Friends' notes files
  carry no page elements, so links never go into them. The add form's note applies to every printed copy.
- **User content.** A code has no role. Re-layouts, page layouts, restyle and Build treat it like a sticker: it stays
  where stickers stay and goes where stickers go (Build already warns that its pages are rebuilt).
- **Print check.** `fold` treats a code like text (warn: a code across the fold will not scan); `edge` uses the usual
  rule on its rotated bounds. `tiny` runs wherever elements are checked, copy covers included.
- **Trace.** The PDF trace reports a code's caption and link, as it does for stamps' lines, so tests can find it.
- **Tests.** `jsQR` is a dev dependency only (it ships in no bundle). Unit tests decode `qrMatrix` output with `jsQR`.
  The Playwright test adds a code in the editor, takes a screenshot of it and decodes it with `jsQR` (PNG read with the
  existing dev dependency `sharp`) to the exact link, then exports and finds the caption and link in the trace or PDF.
  The existing pick-screen test is updated for the new video note.
- **Copy and paste.** Pasted or duplicated codes get new ids and keep their link and caption, as other elements do.
  An invalid link typed in the Inspector is not saved; the field shows the message until it is fixed, and goes back to
  the saved link when it loses focus.
