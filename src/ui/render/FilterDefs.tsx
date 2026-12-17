// The photo colour filters as SVG filters, mounted once beside the app. Photos refer to them with filterCss.
// sRGB interpolation is required: the default (linearRGB) would make the screen differ from the PDF.
import { FILTER_IDS, type FilterId } from '../../core/model'
import { BRIGHTEN_EXPONENT, FILTERS, matrixValues } from '../../core/filters'

/** CSS `filter` value for a photo filter, brightened first when `brighten`; undefined for Original without brighten. */
export function filterCss(f?: FilterId, brighten?: boolean): string | undefined {
  if (brighten) return `url(#tb-bright-${f ?? 'only'})`
  return f ? `url(#tb-filter-${f})` : undefined
}

/** The brighten curve (gamma, exponent 0.8) on each colour channel; it runs before the filter's matrix. */
const BrightenCurve = () => (
  <feComponentTransfer>
    {(['feFuncR', 'feFuncG', 'feFuncB'] as const).map((Func) => <Func key={Func} type="gamma" amplitude="1" exponent={BRIGHTEN_EXPONENT} offset="0" />)}
  </feComponentTransfer>
)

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
        <filter id="tb-bright-only" colorInterpolationFilters="sRGB"><BrightenCurve /></filter>
        {FILTER_IDS.map((id) => (
          <filter key={id} id={`tb-bright-${id}`} colorInterpolationFilters="sRGB">
            <BrightenCurve />
            <feColorMatrix type="matrix" values={matrixValues(FILTERS[id])} />
          </filter>
        ))}
      </defs>
    </svg>
  )
}
