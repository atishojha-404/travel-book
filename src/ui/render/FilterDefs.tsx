// The photo colour filters as SVG filters, mounted once beside the app. Photos refer to them with filterCss.
// sRGB interpolation is required: the default (linearRGB) would make the screen differ from the PDF.
import { FILTER_IDS, type FilterId } from '../../core/model'
import { FILTERS, matrixValues } from '../../core/filters'

/** CSS `filter` value for a photo filter; undefined for Original. */
export function filterCss(f?: FilterId): string | undefined {
  return f ? `url(#tb-filter-${f})` : undefined
}

export function FilterDefs() {
  return (
    <svg aria-hidden="true" focusable="false" width="0" height="0"
      style={{ position: 'absolute', width: 0, height: 0, overflow: 'hidden', pointerEvents: 'none' }}>
      <defs>
        {FILTER_IDS.map((id) => (
          <filter key={id} id={`tb-filter-${id}`} colorInterpolationFilters="sRGB">
            <feColorMatrix type="matrix" values={matrixValues(FILTERS[id])} />
          </filter>
        ))}
      </defs>
    </svg>
  )
}
