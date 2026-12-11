// Shared by the paper generator and its tests. The masters are square so any preset's cover-fit
// crop keeps the middle; the compass rose sits where even the most elongated preset still shows it.
export const PAPER_SIZE = 2400
/** Compass rose centre and outer radius (N label included), as fractions of the master's side. */
export const ROSE = { cx: 0.7, cy: 0.7, r: 0.1 }
