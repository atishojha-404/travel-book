# libheif and libde265 (LGPL-3.0)

Travel Book decodes HEIC photos with **libheif-js**, an Emscripten (WebAssembly) build of
**libheif**, which in turn uses **libde265**. Both are licensed under the GNU Lesser General
Public License, version 3: see `LGPL-3.0.txt` in this folder.

Where to get the source:

- libheif: https://github.com/strukturag/libheif
- libde265: https://github.com/strukturag/libde265
- libheif-js (the WebAssembly build and its JavaScript glue, version 1.23.x): https://github.com/catdad-experiments/libheif-js
- Travel Book itself: see its repository (README, "Credits and licences").

The library is kept replaceable. It is not part of the main application script: it is loaded only
when a HEIC photo is opened, from two separate files in the site's `assets/` folder: the
WebAssembly binary `libheif-<hash>.wasm` and the JavaScript glue chunk `heic-<hash>.js`. To use a
modified libheif, rebuild the project with your version of `libheif-js` (`npm install`,
`npm run build`) and publish the resulting `dist/` folder.

All other credits: `THIRD-PARTY.md`.
