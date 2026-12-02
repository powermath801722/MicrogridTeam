// Branding settings sanitising (owner: proposal-export-engineer). Everything returned is rendered as text or a validated CSS value.
export const DEFAULT_ACCENT = '#1f5fbf';
export const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const LOGO_RE = /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/; // SVG excluded on purpose (script risk)
const MAX_LOGO_CHARS = 1_400_000; // ~1 MB of binary as base64
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const isHexColor = (c) => typeof c === 'string' && HEX_RE.test(c);
const text = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '');

/** WCAG relative luminance of '#rrggbb' -> text colour with the better contrast. */
export function readableOn(hex) {
  const ch = (i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const L = 0.2126 * ch(1) + 0.7152 * ch(3) + 0.0722 * ch(5);
  return (1.05) / (L + 0.05) >= (L + 0.05) / 0.05 ? '#ffffff' : '#111111';
}

/** Returns a safe Branding: invalid colour -> default accent; logo data URL only if a raster image under the size cap. */
export function sanitizeBranding(b) {
  const o = b && typeof b === 'object' ? b : {};
  const accent = isHexColor(o.accent_color) ? o.accent_color.toLowerCase() : DEFAULT_ACCENT;
  const logo = typeof o.logo_data_url === 'string' && o.logo_data_url.length <= MAX_LOGO_CHARS && LOGO_RE.test(o.logo_data_url) ? o.logo_data_url : null;
  return {
    company_name: text(o.company_name, 200),
    logo_text: text(o.logo_text, 40),
    logo_data_url: logo,
    accent_color: accent,
    accent_text: readableOn(accent),
    accent_valid: o.accent_color == null || o.accent_color === '' || isHexColor(o.accent_color),
    prepared_for: text(o.prepared_for, 200),
    date_iso: typeof o.date_iso === 'string' && DATE_RE.test(o.date_iso) ? o.date_iso : '',
  };
}
