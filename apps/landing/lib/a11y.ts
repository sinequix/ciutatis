/**
 * Accessibility helpers for the public site: skip-link copy, landmarks,
 * heading order, and WCAG 2.1 AA contrast.
 */

export const MAIN_CONTENT_ID = "main-content";

export const SKIP_LINK_COPY = {
  es: "Saltar al contenido",
  en: "Skip to content",
} as const;

export const NAV_LANDMARK_LABELS = {
  es: { primary: "Principal", footer: "Pie de página", mobile: "Menú principal" },
  en: { primary: "Primary", footer: "Footer", mobile: "Main menu" },
} as const;

export type PublicLang = keyof typeof SKIP_LINK_COPY;

export function skipLinkLabel(lang: PublicLang): string {
  return SKIP_LINK_COPY[lang];
}

export function navLandmarkLabels(lang: PublicLang): (typeof NAV_LANDMARK_LABELS)[PublicLang] {
  return NAV_LANDMARK_LABELS[lang];
}

export function ariaCurrentPage(active: boolean): "page" | undefined {
  return active ? "page" : undefined;
}

/** `#rgb` or `#rrggbb`. */
export function parseHexColor(value: string): { r: number; g: number; b: number } | null {
  const hex = value.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(hex)) {
    return {
      r: Number.parseInt(hex[0]! + hex[0]!, 16),
      g: Number.parseInt(hex[1]! + hex[1]!, 16),
      b: Number.parseInt(hex[2]! + hex[2]!, 16),
    };
  }
  if (/^[0-9a-fA-F]{6}$/.test(hex)) {
    return {
      r: Number.parseInt(hex.slice(0, 2), 16),
      g: Number.parseInt(hex.slice(2, 4), 16),
      b: Number.parseInt(hex.slice(4, 6), 16),
    };
  }
  return null;
}

function channelLuminance(channel: number): number {
  const scaled = channel / 255;
  return scaled <= 0.04045 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const rgb = parseHexColor(hex);
  if (!rgb) throw new Error(`Not a hex color: ${hex}`);
  return 0.2126 * channelLuminance(rgb.r) + 0.7152 * channelLuminance(rgb.g) + 0.0722 * channelLuminance(rgb.b);
}

/** WCAG contrast ratio, from 1 to 21. */
export function contrastRatio(foreground: string, background: string): number {
  const lighter = Math.max(relativeLuminance(foreground), relativeLuminance(background));
  const darker = Math.min(relativeLuminance(foreground), relativeLuminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}

export function meetsWcagAaText(foreground: string, background: string, large = false): boolean {
  return contrastRatio(foreground, background) >= (large ? 3 : 4.5);
}

export function meetsWcagAaUi(foreground: string, background: string): boolean {
  return contrastRatio(foreground, background) >= 3;
}

/**
 * True when a heading level jumps by more than one (h1 then h3).
 * The first heading may be any level; a missing h1 is a separate check.
 */
export function headingSkips(levels: readonly number[]): boolean {
  for (let index = 1; index < levels.length; index += 1) {
    const previous = levels[index - 1]!;
    const current = levels[index]!;
    if (current > previous + 1) return true;
  }
  return false;
}

/** Public palette after the WCAG AA pass. Keep in sync with `app/globals.css`. */
export const PUBLIC_PALETTE = {
  page: "#fdfcfb",
  panel: "#ffffff",
  ink: "#1c1917",
  muted: "#78716c",
  mutedStrong: "#57534e",
  accent: "#6f5c30",
  accentSoft: "#e2dabc",
  success: "#285e4b",
  borderStrong: "#8a847c",
} as const;
