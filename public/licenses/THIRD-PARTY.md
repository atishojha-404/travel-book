# Credits and licences

Travel Book is licensed under the MIT License. It builds on the following. Photos never leave
your computer; none of these components send anything anywhere.

| Component | Licence | Notes |
| --- | --- | --- |
| libheif-js, with libheif and libde265 | LGPL-3.0 | Decodes HEIC photos. Loaded as separate files; licence text and source links in `LGPL-3.0.txt` and `SOURCES.txt` (this folder). |
| pdf-lib | MIT | Writes the PDFs. |
| PDF.js (pdfjs-dist) | Apache-2.0 | Draws the book's pages into the flipbook and spread images. Loaded only when you make one. |
| harfbuzzjs (HarfBuzz) | MIT (HarfBuzz: "Old MIT") | Shapes text, including Devanagari. |
| exifr | MIT | Reads photo dates and orientation. |
| fflate | MIT | Builds the .zip download. |
| idb-keyval | Apache-2.0 | Browser-side autosave. |
| React | MIT | User interface. |
| Lucide icons (lucide-react) | ISC (some icons from Feather: MIT) | Interface icons. |
| Twemoji graphics | CC-BY 4.0 | Stickers. |
| Caveat, Kalam, Patrick Hand, Shadows Into Light and Amatic SC | SIL OFL 1.1 | Handwriting fonts. |
| Playfair Display and Nunito | SIL OFL 1.1 | Serif and sans-serif fonts. |
| Special Elite | Apache-2.0 | Stamp font. |
| tz database (zone.tab) | Public domain | Places of the time zones. |
| pillow-heif test image | BSD-3-Clause | One HEIC test fixture (development only, not shipped). |

The full copyright and permission notices of every npm package in the app (the ones above and the code
they pull in: scheduler, pako, tslib, @pdf-lib/standard-fonts, @pdf-lib/upng) are in `NPM-LICENSES.txt`
(this folder), generated at build time.

## Twemoji attribution

The stickers are emoji graphics from Twemoji, copyright 2019-present Twitter, Inc. and other
contributors, and copyright 2024-present jdecked and other contributors, licensed under
CC-BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Source: https://github.com/jdecked/twemoji .
The files are unmodified.

## Fonts

Caveat, Kalam, Special Elite, Patrick Hand, Shadows Into Light, Amatic SC, Playfair Display and Nunito
come from https://github.com/google/fonts, unmodified. All are under the SIL Open Font License 1.1
except Special Elite, which is under the Apache License 2.0; the licence texts are in `../fonts/`
(`Caveat-OFL.txt`, `Kalam-OFL.txt`, `PatrickHand-OFL.txt`, `ShadowsIntoLight-OFL.txt`, `AmaticSC-OFL.txt`,
`PlayfairDisplay-OFL.txt`, `Nunito-OFL.txt`, `SpecialElite-LICENSE.txt`).

## Place names

Place names: GeoNames (geonames.org), CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/).
The app's place list is a packed, filtered copy of the GeoNames cities500 data.
