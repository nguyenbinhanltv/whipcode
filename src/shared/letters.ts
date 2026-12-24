/** What the pixel font can draw: printable ASCII, a few more signs, and letters with the accents below. */

export const ACCENTS = {
  grave: '\u0300',
  acute: '\u0301',
  circumflex: '\u0302',
  tilde: '\u0303',
  breve: '\u0306',
  dots: '\u0308',
  hook: '\u0309',
  horn: '\u031b',
  dotBelow: '\u0323',
  cedilla: '\u0327',
} as const;

const KNOWN = new Set<string>(Object.values(ACCENTS));

/** The letter underneath and its accents, as far as they can be drawn. */
export function decompose(char: string): { base: string; accents: string[] } {
  const [base = '', ...accents] = char.normalize('NFD');
  return { base, accents: accents.filter((accent) => KNOWN.has(accent)) };
}

/** One entry per character on screen. */
export const letters = (text: string): string[] => [...text.normalize('NFC')];

/** `text` with everything else replaced, on one line and no longer than `limit`. */
export function drawable(text: string, limit: number): string {
  const line = letters(text.replace(/…/g, '...').replace(/\s+/g, ' ').trim())
    .filter((char) => !/^\p{M}$/u.test(char))
    .map((char) => {
      const { base, accents } = decompose(char);
      return /^[ -~đĐß¿¡]$/.test(base) ? (base + accents.join('')).normalize('NFC') : '?';
    });
  return line.slice(0, limit).join('').trim();
}
