export type Outfit = 'plain' | 'santa' | 'tet';

const lunar = new Intl.DateTimeFormat('en-u-ca-chinese', { month: 'numeric', day: 'numeric' });

/** Santa hats around Christmas, and Tet clothes from the Kitchen Gods' day to the 10th. */
export function outfitFor(date: Date): Outfit {
  if (date.getMonth() === 11 && date.getDate() >= 10 && date.getDate() <= 27) return 'santa';
  const parts = lunar.formatToParts(date);
  const read = (type: string): number =>
    Number.parseInt(parts.find((part) => part.type === type)?.value ?? '', 10);
  const month = read('month');
  const day = read('day');
  return (month === 12 && day >= 23) || (month === 1 && day <= 10) ? 'tet' : 'plain';
}

/** When the lamp on the desk is lit. */
export function isDark(date: Date): boolean {
  return date.getHours() >= 19 || date.getHours() < 6;
}
