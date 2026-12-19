// Millimetres and inches. Everything in the page is kept in millimetres; this turns what a person types into
// millimetres and millimetres into text to show, in either unit.

export const INCH = 25.4;
export const unitName = unit => unit === 'in' ? 'in' : 'mm';

// What is typed in a length box: "6.35", "1/4", "3 1/2", "3-1/2", 0.25", "1/4 in", "6 mm", "2.5 cm".
// A number with no unit written is in `unit`. Returns millimetres, or NaN when it isn't a length.
export function parseLength(text, unit) {
  let t = String(text ?? '').trim().toLowerCase().replace(/[″”“]/g, '"').replace(',', '.');
  if (!t) return NaN;
  let scale = unit === 'in' ? INCH : 1;
  const suffix = t.match(/\s*(mm|cm|inches|inch|in|")$/);
  if (suffix) {
    scale = {mm: 1, cm: 10, '"': INCH}[suffix[1]] ?? INCH;
    t = t.slice(0, suffix.index).trim();
  }
  let value;
  let m;
  if ((m = t.match(/^(\d+)[\s-]+(\d+)\s*\/\s*(\d+)$/))) value = +m[1] + (+m[2]) / (+m[3]);        // 3 1/2
  else if ((m = t.match(/^(\d+)\s*\/\s*(\d+)$/))) value = (+m[1]) / (+m[2]);                      // 1/4
  else if (/^(\d+\.?\d*|\.\d+)$/.test(t)) value = +t;                                              // 6.35
  else return NaN;
  return Number.isFinite(value) ? value * scale : NaN;
}

const trim = (value, places) => String(+value.toFixed(places));
const gcd = (a, b) => b ? gcd(b, a % b) : a;

// "3 1/2", "1/4", "5", from a whole number of `denominator`ths of an inch
function fraction(parts, denominator) {
  const whole = Math.floor(parts / denominator), rest = parts % denominator;
  if (!rest) return String(whole);
  const d = gcd(rest, denominator);
  return `${whole ? whole + ' ' : ''}${rest / d}/${denominator / d}`;
}

// For a length box: metric as a plain number; imperial as a fraction when it is one (down to 1/64), else decimals
export function formatField(mm, unit) {
  if (unit !== 'in') return trim(mm, 2);
  const inches = mm / INCH, sixtyFourths = inches * 64;
  if (Math.abs(sixtyFourths - Math.round(sixtyFourths)) < 0.02) return fraction(Math.round(sixtyFourths), 64);
  return trim(inches, 3);
}

// For labels on the plan and in the text: 1 decimal in mm, 2 in inches
export function formatLength(mm, unit) {
  return unit === 'in' ? trim(mm / INCH, 2) : trim(mm, 1);
}

// For a size worked out on the plan, such as a compartment: whole millimetres, or inches to the nearest 1/16
export function formatSize(mm, unit) {
  return unit === 'in' ? fraction(Math.round(mm / INCH * 16), 16) : String(Math.round(mm));
}

// For a length to saw: inches go to the nearest 1/16, which is as fine as a saw cuts
export function formatCut(mm, unit) {
  return unit === 'in' ? fraction(Math.round(mm / INCH * 16), 16) : trim(mm, 1);
}

// A position on the plan: whole millimetres, or inches to the nearest 1/16
export function formatCoord(mm, unit) {
  return unit === 'in' ? fraction(Math.round(mm / INCH * 16), 16) : mm.toFixed(0);
}

// For spreadsheets: always decimals
export function formatDecimal(mm, unit) {
  return unit === 'in' ? trim(mm / INCH, 3) : trim(mm, 2);
}

export const formatArea = (mm2, unit) => unit === 'in' ? `${Math.round(mm2 / (INCH * INCH))} in²` : `${Math.round(mm2 / 100)} cm²`;
