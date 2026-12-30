# Better text tools: design

Status: waiting for approval.

## Why

A text box has a font, a size, a colour and left, centre or right alignment, and nothing more. People who write a lot
in their book miss bold, italic, even edges, page numbers and help with spelling. The research found no direct requests
for bold, italic or page numbers in photo book makers, so this stays small.

**Decided by the owner:** bold and italic style the whole text box, never single words.

Everything else here is a call made while designing.

## What people see

**Any text box** (panel, and the look drawer on phones):

- A row "Style" with two on/off buttons, **B** (Bold) and *I* (Italic). Ctrl/Cmd+B and Ctrl/Cmd+I do the same while one
  text box is selected or being typed in.
- "Align" gains a fourth choice, **Even edges**: both edges straight, the last line of each paragraph from the left.
- In Amatic SC, which only exists in bold, the B button is off and says "Amatic SC is always bold".
- Each is one undo step. All show while typing in place, and print as they look.

**Book style**, after the day headings: a tick box **Show page numbers**, off at first, with the hint "In the bottom
outside corner. Left off the covers, and where something lies there."

**Spelling:** nothing new to press. The browser's own underlining works in the app's text boxes.

## Goals and limits

- The PDF breaks lines where the screen does, in every combination of font, bold, italic and even edges.
- No new downloads: only the font files already in the app.
- Books saved before this open, look and print exactly as they did.
- A book saved with this still opens in an older copy of the app, which only leaves the new looks out.

Not included: styling single words; bold or italic for captions, stamps, travel pieces, QR captions, the spine, or the
lines an export adds to a cover; styling several selected boxes at once; choosing the place, look or first number of page
numbers; a spelling checker of our own; hyphenation; line spacing.

## Approaches

1. **Whole box (chosen).** One look per text element. Typing stays a plain text box, the same on phones.
2. **Single words.** Closer to Word, but text would become styled runs, and the typing box a rich editor, the part
   most likely to fail with phone keyboards. It can be added later on top of this.

For bold and italic shapes: extra font files would need a download and do not exist for most of these fonts. Leaving
bold to the browser's own thickening was dropped because each browser does it its own way and the PDF could not match.

## How it works

### What is saved

A text element gains `bold?: true`, `italic?: true` and `justify?: true`; each is absent when off. `justify` goes with
`align: 'left'`, and choosing another alignment removes it. It is not a new `align` value, because an older copy of the
app throws away a text whose `align` it does not know. On reading, a value other than `true` is dropped, and so is
`justify` beside another alignment.

The book gains `pageNumbers?: true`, read the same way.

They are kept and lost exactly where a font chosen by hand is: copy, duplicate, a change of style, language or cover
design, and a rebuild. A saved look carries neither these nor the page numbers.

### Bold

- **Caveat, Nunito, Playfair Display:** the font's own weight 700. **Kalam:** its own bold file, already in the app.
- **Patrick Hand, Shadows Into Light, Special Elite:** the ordinary letters with an outline in the text's colour, 0.04 of
  the letter size wide. On screen this is `-webkit-text-stroke`; in the PDF the same letter paths are stroked as well as
  filled. The width may be tuned by eye, but is one number used by both.
- **Amatic SC:** no change. A box switched to it keeps `bold`, which shows again in another font.
- For the outlined fonts the weight stays 400, so the browser never adds its own thickening, and letters borrowed from
  Kalam are outlined like the rest. For the others, borrowed letters use Kalam Bold.
- Letters the device draws use the same weight or outline through the canvas. Emoji are never outlined.

Measured in Chromium: real bold is 1% to 6% wider than regular, and the outline changes no widths. Where the app
estimates whether words fit, bold counts as 6% wider. Pressing B moves or resizes nothing else, as with a change of font.

### Italic

The same letters slanted, by the browser on screen (`font-style: italic`; none of the fonts has an italic, so all are
slanted) and by the same angle in the PDF, about 14 degrees, checked against the browser's drawing. Widths do not change
(measured in Chromium), so lines break where they did.

### Even edges

Lines are broken as for left alignment. Then in each line except the last of its paragraph the room left over is shared
among its spaces. A line without spaces stays at the left. A text with right-to-left letters, or with scripts written
without spaces (Chinese, Japanese, Thai and others), is drawn from the left on screen and in the PDF alike, since
browsers stretch those differently; the choice is still saved. Korean has spaces, but is treated the same way, for one
simple rule.

### Page numbers

- **Where:** the bottom outside corner, inside the safe area: left on left-hand pages, right on right-hand pages.
- **Look:** 9 pt times the font's usual factor, in the style's body font, in the ink the style uses for body text.
- **Which number:** the page's place in the file, the front cover being 1. This matches "Page 7" in the editor and in
  the print check. Every volume of a split book starts again at 1, as each is a book of its own.
- **Left off:** the front and back cover; a page whose paper is a photo; and a page where any element's box, turned as it
  is, touches the number's place. In automatic layouts of 60 photos that corner was free on 21 of 26 pages of an 8 inch
  square book and on all 26 in A4, A5 and A4 landscape.
- It is not an element: it can't be selected, moved or deleted, and is worked out when a page is drawn. One function
  gives its text, box, font, size and colour, or nothing, for the screen and the PDF. So it is right after pages move.
- It shows wherever a page of the book is shown or printed: editor, page view, previews, PDF, booklet, inside file for a
  print shop, and flipbook. The page previews in the Crew screen show it as the PDF would.

### Spelling

Text fields have the browser's checking on by default (measured), and the app's right-click and long-press handling
already leaves text boxes alone. One fix: the page says it is English, so the fields for a book's own words get the
book's language as their `lang`. Whether words are underlined, and in which languages, stays the browser's choice. Chromium
under test has no dictionary, so this is checked by hand in a real browser.

## Testing

- Line breaks and widths on screen against the PDF: every font, plain, bold, italic, both, and with even edges; with
  Nepali text, an emoji and a letter only the device has.
- A bold, an outlined and a slanted word compared as pictures, screen against PDF.
- Even edges: last lines, single-word lines, blank lines, several spaces together, right-to-left and Japanese text.
- Saving: old files unchanged, bad values dropped, a new book still passing the checks of the version before this.
- Page numbers: sides, covers, covered corner, photo paper, moved pages, volumes, friends' copies, booklet.
- Buttons and shortcuts with keyboard, in the panel and in the phone drawer; one undo step each.
- Everything offline, as now.
