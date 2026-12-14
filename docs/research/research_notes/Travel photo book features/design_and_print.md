# Design and print best practice for travel photo books and travel journals

Note on sourcing: Lulu's full Book Creation Guide PDF was downloaded and read directly, so Lulu numbers are primary. Blurb, Mixam, Peecho and PetaPixel pages returned HTTP 403 or partial content to the fetcher. Their numbers come from search-result snippets, older Blurb PDFs, or forum quotes of Blurb's calculator, and are flagged as such. Design-craft guidance comes mostly from photo-book vendors and blogs. Those sources are opinion rather than standards.

## Layout craft: pacing, spreads, panoramas, white space, openers, sequencing, text+photo mix, maps

### Takeaway
Design the two-page spread, not the single page. Vary the rhythm: save full-bleed "hero" images and spreads for key moments, and use grids for sequences. Only run images across the gutter in lay-flat books. In perfect-bound or hardcover books, keep faces and key detail at least about 0.5 in (13 mm) from the fold, or split the spread into two images. Keep colour grading consistent across a spread.

### Cited Findings
- Readers see two facing pages at once, so the spread is the real unit of composition. Mix full-bleed spreads with smaller frames to vary the pace. Use full-bleed for big emotional moments and grids for sequences or timelines. Keep white balance, contrast and grading consistent within a spread. — [PhotoBookPress, "7 Mistakes ... Photo Book Layout"](https://photobookpress.com/blogs/news/7-mistakes-you-re-making-with-your-custom-photo-book-layout-and-how-to-fix-them) (via search summary)
- In perfect-bound books, forcing the book flat strains the spine glue and loses panorama detail in the middle. Lay-flat binding allows panoramas, a centred face, or text across the middle. If a crossing would be compromised, use two full-bleed images meeting at the spine, or one image facing white space. — [PhotoBookPress](https://photobookpress.com/blogs/news/7-mistakes-you-re-making-with-your-custom-photo-book-layout-and-how-to-fix-them); [my-picture.co.uk layflat](https://www.my-picture.co.uk/blog/layflat-photo-book.jsf) (via search summary)
- Hardcover books lose about 0.5 in in the centre gutter. Keep faces and critical detail at least 0.5 in off the gutter unless the book is lay-flat. — vendor guidance surfaced in search ([PrestoPhoto layflat specs](https://prestophoto.com/help/Layflat+InDesign+Specs), [PhotoBookPress](https://photobookpress.com/blogs/news/7-mistakes-you-re-making-with-your-custom-photo-book-layout-and-how-to-fix-them)). I could not confirm exactly which vendor gives which figure.
- Resolution example: a full-bleed 12×18 in spread at 300 dpi needs about 5400×3600 px. — search summary of [Mixtiles design tips](https://mixtiles.com/blog/photo-books/photo-book-design-tips) / [PhotoBookPress](https://photobookpress.com/blogs/news/7-mistakes-you-re-making-with-your-custom-photo-book-layout-and-how-to-fix-them)
- Lulu: "Do not include text that fills the entire width of the spine". Lulu also advises keeping the spine the same colour or graphic as the rest of the cover, because the spine position varies in manufacturing. — [Lulu Book Creation Guide, p.15](https://assets.lulu.com/media/guides/en/lulu-book-creation-guide.pdf)
- Organise either by theme or chronologically. Chronological is the common default for travel scrapbooks. — [Eagle Creek, travel scrapbook](https://www.eaglecreek.com/blog/travel-scrapbook-ideas.html) (via search summary)
- Layering a map behind a sightseeing photo and placing tickets next to matching photos are recommended ways to mix ephemera and maps with photos. — [Mixbook travel scrapbook](https://www.mixbook.com/inspiration/travel-scrapbook) (via search summary)
- Further photo-book storytelling and sequencing guides were found but not fetched: [SLR Lounge, photo book that tells a story](https://www.slrlounge.com/how-to-create-a-photo-book-that-tells-a-story/), [Digital Photography School, 5 tips](https://digital-photography-school.com/?p=32007), [Shutterfly layout ideas](https://www.shutterfly.com/ideas/photo-book-layout-ideas-creative-ways-to-design-every-page/).

### Inferences
- Possible automatic checks:
  - (a) In a non-lay-flat binding, warn when an image crosses the gutter, or when detected faces or text sit within about 13 mm of the fold.
  - (b) Warn about runs of more than N consecutive grid pages with no hero page. This is a pacing heuristic; N is a design choice, not a sourced figure.
  - (c) Warn when the two halves of a spread have very different colour temperatures.
- Chapter openers per day or place, plus a map on each opener, fit the chronological convention. No source gave a rule for how often to use them.
- Text on a gutter-crossing spread should sit entirely on one page.

### Gaps
- I found no sourced, quantitative rule for white-space ratio, images per page, or hero-page frequency. Those remain craft judgement.
- I found no authoritative guidance on opening and closing pages (title, epilogue, "the end" page). Vendor blogs mention them only in passing.
- PetaPixel's article on composing across a double-page spread (thirds alignment, what to keep out of the fold) returned 403: https://petapixel.com/2021/10/11/composing-photographs-across-a-double-page-spread/

## Journal/scrapbook-style conventions

### Takeaway
Typical travel-journal content is ephemera (tickets, boarding passes, receipts, menus, leaflets, pressed flowers), short daily entries rather than full diaries, a mini itinerary or planning page, and tickets or maps placed next to the matching photos. Digital tickets (wallet screenshots) count as ephemera.

### Cited Findings
- If tickets are lost, draw simple ticket shapes and fill them in. Digital tickets and boarding passes (Apple Wallet screenshots) can go in as images. Pockets or envelopes can hold tickets, wrappers and receipts. — [Eagle Creek](https://www.eaglecreek.com/blog/travel-scrapbook-ideas.html) / [LoveCrafts travel scrapbook ideas](https://www.lovecrafts.com/en-gb/c/article/travel-scrapbook-ideas) (via search summary)
- Record the basics and a mini itinerary. Daily entries can be short ("you don't have to write a full travel diary"). Mixing journal-style entries with photos turns a scrapbook into a travel journal. — [Mixbook travel scrapbook](https://www.mixbook.com/inspiration/travel-scrapbook); [Photobox, how to create a travel journal](https://www.photobox.co.uk/blog/diy-craft/how-to-ideas-and-tips-for-your-very-first-travel-journal) (via search summary)
- Things to collect on the trip include flowers or leaves to press, receipts, leaflets, travel tickets, entry tickets, shells, and menus from favourite restaurants. — [Gathered, travel journal ideas](https://www.gathered.how/arts-crafts/art/travel-journal-ideas) (via search summary)
- Blurb's blog recommends "Capture, Collect, and Create" as an approach to travel books (not fetched). — [Blurb blog](https://www.blurb.com/blog/?p=3805)

### Inferences
- Features that map onto these conventions include ticket and boarding-pass "pieces" (which can be generated from data when no scan exists), receipt and menu stubs, a daily-entry block with date, place and weather, an itinerary page, and map-behind-photo layers.
- Handwritten-style captions are common in this genre. Script fonts are less legible at small sizes, so they need a higher minimum size than body text (see the readability section).

### Gaps
- I found no source on "trip by numbers" pages (km travelled, countries, photos taken, etc.). The idea is common in templates, but I have no citation for it.
- I found no source with typographic rules for handwritten or script caption fonts in printed photo books.
- Quotes pages are not covered by the sources found.

## Print-technical rules

### Takeaway
Use these defaults:
- 3–3.175 mm (0.125 in) bleed on all trimmed edges.
- A safe zone of 6.35 mm (Blurb photo books) to 12.7 mm (Lulu) from trim.
- A larger binding-edge margin that grows with page count in perfect-bound books.
- 300 ppi effective resolution as the target. 200 ppi is the practical floor, and 150 ppi is acceptable only for simple graphics.
- sRGB images are accepted by most photo-book and print-on-demand services.
- Plain 100K black for small text. Total ink of 240–270% for rich blacks.
- Fonts always embedded, transparencies flattened, PDF/X-1a or PDF/X-3 (some services use PDF/X-4).
- Spine width calculated from page count with each provider's own formula or table.

### Cited Findings

**Bleed**
- Lulu requires a 0.125 in (3.175 mm) bleed on all sides. If a file has no edge content, Lulu's system adds the bleed automatically. The trim tolerance is ±0.125 in (3.175 mm). Example: 6×9 in trim gives a 6.25×9.25 in (158.75×234.95 mm) page. — [Lulu Book Creation Guide pp.9–10, 23, 25](https://assets.lulu.com/media/guides/en/lulu-book-creation-guide.pdf)
- Blurb (8×10 photo book): 0.125 in bleed on the top, bottom and outside edges, giving an exported page of 8.125×10.25 in. — Blurb calculator values quoted in an [Adobe Community thread](https://community.adobe.com/t5/lightroom-classic-discussions/how-to-quot-export-book-to-pdf-quot-with-quot-bleed-quot/m-p/9570752/highlight/true). This is secondhand; check it against the [Blurb booksize calculator](https://www.blurb.co.uk/make/pdf_to_book/booksize_calculator), which did not show numbers to the fetcher.
- Mixam: 3 mm bleed for most products, and 20 mm bleed on hardcover covers (the case wrap). — [Mixam file setup](https://mixam.co.uk/support/filesetup) (via search snippet; the page returned 403)

**Safe zone / margins**
- Lulu: minimum safety margin of 0.5 in (12.7 mm) inside the trim, for interior and cover alike. — [Lulu guide pp.17, 23–24](https://assets.lulu.com/media/guides/en/lulu-book-creation-guide.pdf)
- Blurb 8×10 photo book: safe boundary 0.25 in (6.35 mm) on the top, bottom and outside edges, and 0.5 in (12.7 mm) on the binding edge. — Blurb calculator quoted in an [Adobe Community thread](https://community.adobe.com/t5/lightroom-classic-discussions/how-to-quot-export-book-to-pdf-quot-with-quot-bleed-quot/m-p/9570752/highlight/true) (secondhand)
- A UK printer recommends a 5 mm safe area and a 10 mm gutter. — [WTTB artwork guide](https://wttb.co.uk/media/artwork_guides/37bc8a56b9f45c292fb37b5ae1a04650.pdf) (via search snippet)

**Gutter by binding and page count (Lulu, perfect-bound / hardcover)**
- Amount added to the inside safety margin, with the recommended total inside margin in brackets:
  - 60 pages or fewer: 0 mm (13 mm total)
  - 61–150 pages: 3 mm (16 mm)
  - 151–400 pages: 13 mm (25 mm)
  - 400–600 pages: 16 mm (29 mm)
  - over 600 pages: 19 mm (32 mm)
- Add the gutter only on the spine side. Coil-bound and saddle-stitched books need no gutter.
- Interior spec: "A minimum 0.2 in/2.08 mm Gutter Margin". Note that 0.2 in is actually 5.08 mm, so the guide has a typo.
- [Lulu guide p.9 and p.23](https://assets.lulu.com/media/guides/en/lulu-book-creation-guide.pdf)
- Lay-flat binding: content can cross the centre (see the layout section). No mm gutter figure for lay-flat was retrievable from Blurb, Peecho or PrestoPhoto. The [Peecho lay-flat guideline](https://support.peecho.com/hc/en-us/articles/19732208244252-Layflat-photo-books-File-set-up-guideline) returned 403.

**Resolution / effective DPI**
- Lulu: embedded images must be at least 300 PPI and no more than 600 PPI (interior and cover). Lulu's guide also lists 150 PPI as the "minimum resolution for simple graphics intended for print" and 300 PPI as the ideal for detailed images. — [Lulu guide pp.4–5, 23–24](https://assets.lulu.com/media/guides/en/lulu-book-creation-guide.pdf)
- Blurb: the older guide says images "should be between 150 and 300 DPI". Lightroom's Blurb module says Blurb prints at 300 dpi and shows a warning icon when an image falls below 300 dpi at placed size. Blurb recommends at least 200 dpi. — [Blurb FewThingsToKnow PDF](https://blurb.com/downloads/pdf_to_book/FewThingsToKnow.pdf) (via search snippet); [Adobe Community, Lightroom/Blurb](https://community.adobe.com/t5/lightroom-classic-discussions/photo-size-lightroom-sends-to-blurb/td-p/12808312) (via search summary)
- Blurb's BookWright warns when an image's resolution is low relative to its size on the page. — [Blurb support: grainy/blurry/pixelated images](https://support.blurb.com/hc/en-us/articles/207794966-How-to-prevent-grainy-blurry-or-pixelated-images) (via search snippet)
- Mixbook recommends 300 DPI or higher. Its red exclamation icon depends on placed frame size: the same photo can warn in a full-page frame and be fine as a thumbnail. Lower resolution is "not unusable" but prints at lower quality. — [Mixbook, red exclamation point](https://www.mixbook.com/inspiration/red-exclamation-point-error); [Mixbook, photo resolution for print](https://app.mixbook.com/inspiration/photo-resolution-for-print) (via search summary)
- Shutterfly warns when an image "may not meet the minimum size requirements" and notes that cropping lowers effective resolution. It publishes no ppi threshold. — [Shutterfly, maximizing photo resolution](https://support.shutterfly.com/s/article/maximizing-photo-resolution-expert-tips) (via search summary)
- IngramSpark (third-party summary): images under 200 ppi may be rejected, and 300 ppi is recommended. — [publishing.co.uk IngramSpark cover template guide](https://publishing.co.uk/guides/ingramspark-cover-template/) (via search summary)
- Camera files often carry 72 ppi metadata, which has no effect. What matters is pixel dimensions divided by placed size. — [Adobe Community](https://community.adobe.com/t5/lightroom-classic-discussions/photo-size-lightroom-sends-to-blurb/td-p/12808312) (via search summary)

**Colour**
- Lulu sets up documents in RGB with sRGB IEC61966-2.1 and applies sRGB to images before export. Files already in CMYK stay CMYK and are not converted back. Lulu's printer profiles are sRGB IEC61966-2.1 (RGB) and Coated GRACoL 2006 (CMYK). Grayscale images should use the grayscale colour space, with gamma 2.2–2.4. Tints of 20% or less are hard to control. — [Lulu guide pp.5–6](https://assets.lulu.com/media/guides/en/lulu-book-creation-guide.pdf)
- Blurb (current help page): Canva exports should be flattened RGB. Black text should be 100% black ink. Avoid spot and registration colours. Use perceptual rendering intent. — [Blurb booksize calculator / PDF-to-Book notes](https://www.blurb.co.uk/make/pdf_to_book/booksize_calculator)
- Peecho: RGB colour profile for softcover books. Magazines use a PDF/X-4 check with Coated FOGRA39. — [Peecho softcover guideline](https://support.peecho.com/hc/en-us/articles/19731377793564-Softcover-books-File-set-up-guideline), [Peecho magazines](https://support.peecho.com/hc/en-us/articles/19746186078876-Magazines-File-set-up-guideline) (via search snippets)
- Screen versus print brightness:
  - Editing on a screen that is too bright is a common cause of dark prints.
  - Typical monitors run at about 300 cd/m² or more.
  - Common calibration targets are 90–120 cd/m². Canon recommends gamma 2.2, D50 and 120 cd/m².
  - Some users find that 80 cd/m² matches their prints better, so the right level depends on viewing light.
  - [PhotoReview / BenQ](https://www.photoreview.com.au/featured/how-to-achieve-prints-with-the-right-brightness-colour-and-tonality/); [BenQ, ideal monitor brightness](https://benq.com/en/knowledge-center/knowledge/what-is-the-ideal-brightness-of-a-photographers-monitor.html); [Canon manual](https://ij.manual.canon/ij/webmanual/PrintStudioPro/W/1.2/FI/DPPG/dppg_2-03.html); [Adobe Community thread](https://community.adobe.com/t5/lightroom-classic-discussions/screen-luminosity-for-editing-printing/m-p/13868792/highlight/true) (via search summaries)

**Black text vs rich black / ink limits**
- Lulu: solid black prints as 100% K with no other colours. If other colours are added for richness, total area coverage must not exceed 270%. — [Lulu guide p.5](https://assets.lulu.com/media/guides/en/lulu-book-creation-guide.pdf)
- Use plain 100K for small text and fine lines, because misregistration across four plates blurs rich-black text. One printer sets the threshold at text under 12 pt. Common rich-black recipes are C60 M40 Y40 K100 (240%) or C40 M30 Y30 K100 (200%). One printer advises keeping total ink below 250%. — [Mixam, standard vs rich black](https://mixam.co.uk/support/standardvsrichblack); [Helloprint](https://www.helloprint.com/en-ie/help-centre/what-is-the-difference-between-rich-black-and-100-black); [PrintNinja](https://printninja.com/standard-black-vs-rich-black/); [Wikipedia: Rich black](https://en.wikipedia.org/wiki/Rich_black) (via search summaries)
- IngramSpark: total ink of 240% (third-party summary). High ink coverage can cause streaking, spotting and cracking. — [IngramSpark: Resolving Common File Issues](https://help.ingramspark.com/hc/en-us/articles/40815017562381-Resolving-Common-File-Issues); [publishing.co.uk](https://publishing.co.uk/guides/ingramspark-cover-template/) (via search summary)
- Minimum line weight: 0.25 pt (one printer). — [Kennesaw State print shop tips](https://printshop.kennesaw.edu/page/file-preparation-tips) (via search summary)
- Sources disagree on the ink limit: Lulu allows 270%, IngramSpark 240%, and one generic printer says below 250%. The lowest of these, 240%, is the safe common denominator.

**Spine width**
- Lulu paperback: spine (in) = pages / 444 + 0.06. In mm: pages / 17.48 + 1.524. For example, 100 pages gives 0.285 in (7.25 mm). — [Lulu guide p.13](https://assets.lulu.com/media/guides/en/lulu-book-creation-guide.pdf)
- Lulu hardcover uses a stepped table:
  - 0–23 pages: not available
  - 24–84: 6 mm
  - 85–140: 13 mm
  - 141–168: 16 mm
  - 169–194: 17 mm
  - 195–222: 19 mm
  - 223–250: 21 mm
  - 251–278: 22 mm
  - 279–306: 24 mm
  - 307–334: 25 mm
  - …up to 800 pages: 54 mm
  - [Lulu guide p.14](https://assets.lulu.com/media/guides/en/lulu-book-creation-guide.pdf)
- Cover spread width = back + spine + front (+ bleed). Generic formula: width = spine + 2 × page width, height = book height. — search snippet of [Brighton viscommtech guide](https://blogs.brighton.ac.uk/viscommtech/digital-resources/indesign-tips/getting-ready-to-print)
- Spine text:
  - Lulu: no spine text at 80 pages or fewer.
  - IngramSpark (third-party summary): no spine text on perfect-bound books under 48 pages.
  - Leave clearance on both sides of spine text.
  - [Lulu guide p.15](https://assets.lulu.com/media/guides/en/lulu-book-creation-guide.pdf); [publishing.co.uk](https://publishing.co.uk/guides/ingramspark-cover-template/)
- Mixam and Blurb tell you to use their calculator or template for the exact spine. Neither publishes a formula. Spine width depends on paper (caliper), so formulas are provider- and paper-specific. — [Mixam file setup](https://mixam.co.uk/support/filesetup) (snippet); [Blurb booksize calculator](https://www.blurb.co.uk/make/pdf_to_book/booksize_calculator)

**Page counts**
- Lulu: paperback minimum 32 interior pages, hardcover minimum 24. Coil-bound and saddle-stitched books need no spine calculation. — [Lulu guide p.13](https://assets.lulu.com/media/guides/en/lulu-book-creation-guide.pdf)
- Blurb:
  - Submit an even number of pages.
  - Saddle-stitched books must be a multiple of 4.
  - Layflat paper is limited to 110 pages.
  - Other paper limits are 80, 240, 440 or 480 pages, depending on paper.
  - Photo-book trims are 5×5, 7×7, 8×10, 10×8, 13×11 and 12×12 in.
  - [Blurb booksize calculator page](https://www.blurb.co.uk/make/pdf_to_book/booksize_calculator)

**PDF standard and fonts**
- Blurb: PDF/X-3:2002 using the Blurb preset (2010 guide). The current page says PDF/X-1a when exporting from Word. Exact page sizes are required, or the PDF fails Blurb's post-upload preflight. — [Blurb FewThingsToKnow](https://blurb.com/downloads/pdf_to_book/FewThingsToKnow.pdf), [Blurb NonAdobe Workflow](https://www.blurb.com/downloads/pdf_to_book/NonAdobe_Workflow.pdf), [Blurb calculator page](https://www.blurb.co.uk/make/pdf_to_book/booksize_calculator)
- IngramSpark: PDF/X-1a:2001 by default, with PDF/X-3:2002 also preferred. Files with unembedded fonts are rejected. — [IngramSpark help (via search summary)](https://help.ingramspark.com/hc/en-us/articles/35306907207821-Interior-File-Creation)
- Lulu requires:
  - a single-page (not spread) interior PDF
  - all fonts embedded
  - transparencies flattened
  - no trim, bleed or margin marks
  - no password or security protection
  - a cover as a single spread PDF (back + spine + front)
  - [Lulu guide pp.23–24](https://assets.lulu.com/media/guides/en/lulu-book-creation-guide.pdf)
- Peecho: embed all fonts and flatten transparencies. Via Flipsnack, Peecho adds crop marks and bleed itself. — [Peecho softcover](https://support.peecho.com/hc/en-us/articles/19731377793564-Softcover-books-File-set-up-guideline); [Flipsnack help](https://help.flipsnack.com/en/guidelines-for-a-print-ready-pdf-in-flipsnack-upload-or-design-from-scratch) (snippets)

### Inferences
- A generator should make bleed, safe and gutter values per-provider configuration, not constants. Reasonable defaults:
  - bleed 3.175 mm
  - safe 12.7 mm, or 6.35 mm for photo-book mode
  - binding-edge safe 12.7 mm, plus Lulu's page-count gutter table for perfect binding
  - 0 extra gutter for saddle-stitch, coil and lay-flat
- Preflight checks:
  - Effective ppi = pixel width / placed width in inches, after crop. Error below 150, warn below 200, note below 300. Optionally warn above 600 for Lulu.
  - Small text (under 12 pt) and hairlines must be pure K, not rich black or RGB (0,0,0) converted into four-colour black.
  - Total ink must not exceed 240–270%.
  - All fonts embedded.
  - Page count even, a multiple of 4 for saddle-stitch, and within each provider's min/max.
  - Spine text suppressed at 80 pages or fewer (Lulu) or under 48 pages (IngramSpark).
  - Crop and bleed marks are off.
- Rich black from sRGB #000000: when a provider converts RGB to CMYK, pure RGB black usually becomes four-colour black, which hurts small text. This inference is not sourced. Emitting text as DeviceGray or CMYK K-only avoids it.
- To offset dark prints, offer an optional "print brightness" lift or soft-proof preview. Screens run at 300+ cd/m², while the print-matched target is 80–120 cd/m².

### Gaps
- I could not retrieve current Blurb, Mixam or Peecho spec pages (403). Blurb's per-size bleed, safe and spine numbers, Peecho's lay-flat gutter, and Mixam's gutter per binding come from secondhand sources or are missing.
- I found no lay-flat-specific gutter or safe figure in mm from any provider.
- Printique was not covered.
- PDF/X-4 acceptance at Blurb and Lulu today is unconfirmed. Lulu's guide names no PDF/X standard, only embedding and flattening.

## Accessibility/readability: minimum font sizes for captions in print

### Takeaway
There is no formal standard. Common practice: body text 9–12 pt (10–11 pt typical), captions 0.5–2 pt smaller than body (about 8–9.5 pt). Treat 8 pt as the practical floor for captions, with 6 pt the absolute minimum for printed items. Script or handwritten fonts and older readers call for larger sizes.

### Cited Findings
- Set captions one to two points below body size. A 10–11 pt body takes 9–9.5 pt captions. Another guide says 0.5–2 pt smaller than body. — [MyFonts, Captions part 1](https://myfonts.com/pages/fontscom-learning-fyti-situational-typography-captions-part-1) / [MyFonts font manual, captions](https://www.myfonts.com/a/font/content/the-font-manual/captions) (via search summary)
- Printed body text should be 9–11 pt for maximum legibility. — [LinkedIn Learning, "Set printed body text from 9–11 points"](https://www.lynda.com/Design-Page-Layout-tutorials/07-Set-printed-body-text-from-9-11-points/147012/360833-4.html). Butterick suggests 10–12 pt in print. — [Practical Typography, point size](https://practicaltypography.com/point-size.html) (via search summary)
- A print vendor gives 6 pt as the smallest size it uses on printed items. The vendor also says the minimum depends on font style, stroke thickness and printing process. — [Jukebox Print, smallest font size](https://support.jukeboxprint.com/en/articles/3190067-what-is-the-smallest-font-size-i-should-use) (via search summary)
- A forum commenter calls 9 pt "a bit on the low side" for older readers. — [Briar Press, minimum size for body copy](https://www.briarpress.org/31294) (via search summary)

### Inferences
- Suggested generator rules:
  - Warn on captions under 8 pt and block under 6 pt.
  - Raise the threshold by about 1–2 pt for script or handwritten faces and for thin weights. This adjustment is not sourced; it follows from the stroke-thickness caveat.
  - Warn on light-coloured text under about 20% tint, since Lulu says tints of 20% or less are hard to control.
  - Warn on text over busy photos without a scrim.

### Gaps
- I found no accessibility standard (comparable to WCAG for screens) that sets a print caption minimum. Contrast and x-height rules for print captions were not found in sources.
