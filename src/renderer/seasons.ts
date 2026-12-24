export type Outfit = 'plain' | 'santa' | 'tet' | 'halloween' | 'midautumn' | 'birthday';

const lunar = new Intl.DateTimeFormat('en-u-ca-chinese', { month: 'numeric', day: 'numeric' });

/** `birthday` is `MM-DD`. Someone born on a 29th of February has a party every year. */
function isBirthday(date: Date, birthday: string): boolean {
  const [month = 0, day = 0] = birthday.split('-').map(Number);
  if (date.getMonth() + 1 !== month) return false;
  const last = new Date(date.getFullYear(), month, 0).getDate();
  return date.getDate() === Math.min(day, last);
}

/**
 * Your birthday, Santa hats around Christmas, pumpkins before Halloween, Tet clothes from the
 * Kitchen Gods' day to the 10th, and lanterns in the days around the full moon of the 8th month.
 */
export function outfitFor(date: Date, birthday = ''): Outfit {
  if (birthday && isBirthday(date, birthday)) return 'birthday';
  if (date.getMonth() === 11 && date.getDate() >= 10 && date.getDate() <= 27) return 'santa';
  if (date.getMonth() === 9 && date.getDate() >= 24) return 'halloween';
  const parts = lunar.formatToParts(date);
  const read = (type: string): number =>
    Number.parseInt(parts.find((part) => part.type === type)?.value ?? '', 10);
  const month = read('month');
  const day = read('day');
  if ((month === 12 && day >= 23) || (month === 1 && day <= 10)) return 'tet';
  return month === 8 && day >= 9 && day <= 16 ? 'midautumn' : 'plain';
}

/** When the lamp on the desk is lit. */
export function isDark(date: Date): boolean {
  return date.getHours() >= 19 || date.getHours() < 6;
}
