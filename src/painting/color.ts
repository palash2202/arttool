export function hexToRgb(hex: string) {
  const normalized = hex.replace("#", "");
  const value = parseInt(normalized.length === 3
    ? normalized.split("").map((char) => char + char).join("")
    : normalized, 16);

  return {
    r: (value >> 16) & 255,
    g: (value >> 8) & 255,
    b: value & 255
  };
}

export function rgba(hex: string, alpha: number) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function rgbToHex(r: number, g: number, b: number) {
  return `#${[r, g, b]
    .map((value) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0"))
    .join("")}`;
}

export function pigmentMix(a: string, b: string, amount = 0.5) {
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  const mixChannel = (x: number, y: number) => {
    const ax = x / 255;
    const by = y / 255;
    const mixed = 1 - Math.sqrt((1 - ax) ** 2 * (1 - amount) + (1 - by) ** 2 * amount);
    return mixed * 255;
  };

  return rgbToHex(mixChannel(ca.r, cb.r), mixChannel(ca.g, cb.g), mixChannel(ca.b, cb.b));
}
