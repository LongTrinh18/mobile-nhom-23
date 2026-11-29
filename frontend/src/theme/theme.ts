/** Shared visual contract for every screen. Keep colors and sizes here instead of hard-coding them. */
export const theme = {
  colors: {
    /** Cloud: a vivid sky blue paired with violet; pastel tints only for soft backgrounds. Text colours are ≥ 4.5:1 on white. */
    primary: '#1D63F0',
    primaryPressed: '#1650C8',
    primarySoft: '#E6EEFF',
    /** violet: second brand colour (gradients, free shipping, staff accents) */
    accent: '#6D4AFF',
    accentSoft: '#EFEBFF',
    /** prices and totals: a warm rose red that stands out against the blue */
    price: '#E11D48',
    /** sale and discount badges */
    blush: '#BE123C',
    blushSoft: '#FFE4EA',
    ink: '#161823',
    text: '#2B2D35',
    muted: '#80838C',
    subtle: '#A8AAB0',
    surface: '#FFFFFF',
    background: '#F5F7FC',
    /** Warm studio backdrop shared by product photos and the category atlas. */
    canvas: '#F1EEE8',
    soft: '#EFF2F9',
    border: '#E6EAF3',
    borderStrong: '#D2D9E7',
    danger: '#D92D20',
    dangerSoft: '#FEF3F2',
    success: '#039855',
    successSoft: '#ECFDF3',
    warning: '#C4320A',
    warningSoft: '#FFF6ED',
    info: '#1570EF',
    infoSoft: '#EFF8FF',
    overlay: 'rgba(22, 24, 35, 0.45)',
  },
  /** CSS gradients for `backgroundImage` (RN 0.88 + web). Always set a backgroundColor fallback next to them. */
  gradient: {
    /** buttons, own chat bubbles, send: blue → lavender, white text stays ≥ 4.5:1 */
    brand: 'linear-gradient(135deg, #1D63F0 0%, #6D4AFF 100%)',
    /** hero banners: bright sky blue → indigo → violet, white text on top */
    hero: 'linear-gradient(120deg, #1D63F0 0%, #4F5BFF 55%, #8A4DFF 100%)',
  },
  spacing: { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 },
  radius: { sm: 6, md: 8, lg: 12, xl: 16, pill: 999 },
  font: { title: 20, section: 16, body: 14, small: 12, tiny: 11 },
  /** Minimum comfortable touch target on phones. */
  touch: 44,
  shadow: {
    card: { boxShadow: '0px 1px 2px rgba(22, 24, 35, 0.05)' },
    raised: { boxShadow: '0px -2px 10px rgba(22, 24, 35, 0.06)' },
  },
} as const;
