# Letters of long texts once in a PDF

## Why
Every letter of a PDF is its outline, written out in full each time. That was little for captions, but a pasted diary has
thousands of words. 1,800 words in the Vintage style make 14 MB and take about 11 seconds to draw; the other fonts make 2 MB.
With each letter stored once and put where it is needed, a trial made 0.13 MB in 1 second (Vintage) and 0.07 MB (others).

## Goal
Long texts make small files, fast, and print exactly as they do now. No setting, nothing new in the book file.

## Ways looked at
- **Each letter once as a form (chosen).** An ordinary part of PDF, already used here for photos and the booklet's pages.
- **A font in the PDF.** Smaller still, but needs a new package to cut fonts down, and printers handle odd fonts less surely.
- **Fewer points in the letters.** Changes how they look, and saves little.

## Rules
1. A text element of more than 100 characters (`LONG_TEXT`) is drawn with letters stored once. A shorter one, and everything else
   (captions, titles, travel pieces, page numbers, lines the export adds), is written byte for byte as before. Golden files stay.
2. A letter is one form per document, font, weight, slant, glyph and way of drawing (filled, or filled with an outline for bold
   letters made that way). It has no colour or size of its own: it takes the text's, and is scaled to it. A slant and an
   outline's width are part of the letter, so that they come out as now. A letter with nothing to see makes no form.
   A cover sheet for a print shop stores its letters once per panel: the back and the front are each drawn in a document of their
   own, then put on the sheet. Sharing them would save about 15 to 55 KB a file, and mean holding the photos of both panels at once.
3. Letters stand where they stand now: the same shaping, widths, spaces of even edges and line ends, to within 0.001 pt.
4. Runs in Devanagari and other scripts whose letters join stay outlines, so that no hairline shows where they meet.
   The device's own letters and emoji stay as they are. A text that is not fully opaque stays outlines too.
5. It works in every file the app makes: the book, copies, volumes, cover sheets, printers' files, both booklets.
   A booklet's loose pages are deleted after they are embedded, and the letters must still be found.
6. The outlines of a long text are not made first and thrown away.

## Checks
- The same page drawn both ways and made into pictures (pdftoppm, only by hand; not a test that needs it) differs in no more
  than the smoothing of edges, in all fonts, plain, bold, italic, both, even edges, turned.
  One exception, on screen only: poppler moves a shape that is a single rectangle, such as an underscore, to whole pixels, so
  such a sign looks a little sharper and darker there, within about one pixel. Ghostscript and pdf.js do not.
- By test: the place and size of every letter both ways agree; each letter is stored once over many pages; a 10,000-word
  Vintage text stays under 1 MB; short texts and all golden prints are unchanged.
- The files open without a complaint in pdf.js, poppler and Ghostscript.
