// pdf.js's own worker, with what an older browser lacks added first (a worker does not share the page's built-ins).
import './oldBrowsers'
import 'pdfjs-dist/legacy/build/pdf.worker.min.mjs'
