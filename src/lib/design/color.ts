export function normalizeHex(hex: string): string | null {
  const h = hex.trim().replace("#", "");
  if (/^[0-9a-fA-F]{3}$/.test(h)) {
    return `#${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}`.toLowerCase();
  }
  if (/^[0-9a-fA-F]{6}$/.test(h)) return `#${h.toLowerCase()}`;
  if (/^[0-9a-fA-F]{8}$/.test(h)) return `#${h.slice(0, 6).toLowerCase()}`;
  return null;
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const n = normalizeHex(hex);
  if (!n) return null;
  return {
    r: parseInt(n.slice(1, 3), 16),
    g: parseInt(n.slice(3, 5), 16),
    b: parseInt(n.slice(5, 7), 16),
  };
}

function channel(c: number) {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number | null {
  const rgb = hexToRgb(hex);
  if (!rgb) return null;
  return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b);
}

export function contrastRatio(a: string, b: string): number | null {
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  if (l1 == null || l2 == null) return null;
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

export function hexDistance(a: string, b: string): number | null {
  const aa = hexToRgb(a);
  const bb = hexToRgb(b);
  if (!aa || !bb) return null;
  return Math.hypot(aa.r - bb.r, aa.g - bb.g, aa.b - bb.b);
}

export function nearerHex(sample: string, palette: string[]): { hex: string; distance: number } | null {
  let best: { hex: string; distance: number } | null = null;
  for (const hex of palette) {
    const d = hexDistance(sample, hex);
    if (d == null) continue;
    if (!best || d < best.distance) best = { hex, distance: d };
  }
  return best;
}

export function parseShadow(value: string): { dx: number; dy: number; blur: number; color: string; opacity: number } | null {
  const parts = value.split(",").map((s) => s.trim());
  if (parts.length < 4) return null;
  const dx = Number(parts[0]);
  const dy = Number(parts[1]);
  const blur = Number(parts[2]);
  const color = parts[3] ?? "#161618";
  const opacity = parts[4] != null ? Number(parts[4]) : 0.2;
  if (![dx, dy, blur, opacity].every(Number.isFinite)) return null;
  return { dx, dy, blur, color, opacity };
}

export function formatShadow(s: { dx: number; dy: number; blur: number; color: string; opacity: number }) {
  return `${s.dx},${s.dy},${s.blur},${s.color},${s.opacity}`;
}

export function parseTypeValue(value: string): { fontSize: number; lineHeight: number; fontWeight: number; fontFamily?: string } | null {
  const parts = value.split(",").map((s) => s.trim());
  if (parts.length < 3) return null;
  const fontSize = Number(parts[0]);
  const lineHeight = Number(parts[1]);
  const fontWeight = Number(parts[2]);
  if (![fontSize, lineHeight, fontWeight].every(Number.isFinite)) return null;
  return { fontSize, lineHeight, fontWeight, fontFamily: parts[3] || undefined };
}
