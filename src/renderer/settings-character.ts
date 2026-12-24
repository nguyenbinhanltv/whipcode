import type { Text } from '../shared/strings';
import {
  CHARACTERS,
  CLOTHES,
  HAIRS,
  HAIR_COLORS,
  type DevStyle,
  type PackFile,
  type PackProblem,
  type SettingsApi,
  type SettingsPayload,
} from '../shared/types';
import { drawDevSheet } from './dev-art';
import { el, select } from './settings-kit';
import { DEV_LAYOUT, SpriteSheet, type DevAnimation } from './sprites';

type Say = (text: Text, ...values: (string | number)[]) => string;

const CHARACTER_NAMES: Record<DevStyle['character'], Text> = { dev: 'Developer', cat: 'Boss Cat' };
const HAIR_NAMES: Record<DevStyle['hair'], Text> = {
  messy: 'Messy',
  short: 'Short',
  long: 'Long',
  bun: 'Bun',
};
const COLOR_NAMES: Record<DevStyle['hairColor'], Text> = {
  brown: 'Brown',
  black: 'Black',
  blond: 'Blond',
  red: 'Red',
  grey: 'Grey',
};
const CLOTHES_NAMES: Record<DevStyle['clothes'], Text> = {
  blue: 'Blue',
  green: 'Green',
  purple: 'Purple',
  black: 'Black',
  pink: 'Pink',
};
const PROBLEMS: Record<PackProblem, Text> = {
  nothing: 'No file has a name like dev-sheet.png or claude-sheet.png.',
  size: 'A PNG has the wrong size: 256 x 240 for the dev, 224 x 312 for a bot.',
  failed: 'The files could not be saved.',
};

const preview = el('canvas', { width: DEV_LAYOUT.cellWidth, height: DEV_LAYOUT.cellHeight });
preview.id = 'character-preview';
let shown = '';
let sheet: SpriteSheet<DevAnimation> | null = null;
let problem: PackProblem | null = null;

/** The next frame of the preview. */
export function drawCharacter(): void {
  const ctx = preview.getContext('2d');
  if (!ctx || !sheet) return;
  ctx.clearRect(0, 0, preview.width, preview.height);
  sheet.draw(ctx, 'idle', performance.now() / 1000, 0, 0);
}

/** The PNG files of a drop, and the name of the folder if it was one. */
async function dropped(transfer: DataTransfer): Promise<{ name: string | null; files: File[] }> {
  const [first] = [...transfer.items].map((item) => item.webkitGetAsEntry());
  if (!first?.isDirectory) return { name: null, files: [...transfer.files] };
  const reader = (first as FileSystemDirectoryEntry).createReader();
  const entries = await new Promise<FileSystemEntry[]>((resolve, reject) =>
    reader.readEntries(resolve, reject),
  );
  const files = await Promise.all(
    entries
      .filter((entry) => entry.isFile)
      .map((entry) => new Promise<File>((ok, no) => (entry as FileSystemFileEntry).file(ok, no))),
  );
  return { name: first.name, files };
}

export function characterSection(now: SettingsPayload, say: Say, api: SettingsApi): HTMLElement {
  const { values, packs } = now;
  const cat = values.character === 'cat';

  const look = JSON.stringify([values.character, values.hair, values.hairColor, values.clothes]);
  if (look !== shown) {
    shown = look;
    const art = drawDevSheet({ ...values, outfit: 'plain', handle: false, blankBand: false });
    sheet = new SpriteSheet(art, DEV_LAYOUT);
  }

  const add = async (name: string | null, files: File[]): Promise<void> => {
    const pngs = files.filter((file) => file.name.toLowerCase().endsWith('.png'));
    const read = pngs.map(async (file): Promise<PackFile> => {
      return { name: file.name, data: new Uint8Array(await file.arrayBuffer()) };
    });
    problem = await api.addPack(name ?? say('My characters'), await Promise.all(read));
    const message = document.getElementById('pack-problem');
    if (message) message.textContent = problem ? say(PROBLEMS[problem]) : '';
  };

  const line = (id: string, title: Text, control: HTMLElement): HTMLElement => {
    control.id = id;
    return el('div', { className: 'row' }, el('label', { htmlFor: id }, say(title)), control);
  };
  const named = <T extends string>(
    options: readonly T[],
    names: Record<T, Text>,
  ): (readonly [T, string])[] => options.map((option) => [option, say(names[option])] as const);

  const characters: (readonly [string, string])[] = [
    ...named(CHARACTERS, CHARACTER_NAMES),
    ...packs.map((pack) => [`pack:${pack}`, say('Your characters: {0}', pack)] as const),
  ];
  const usesPack = packs.includes(values.pack);
  const who = select(characters, usesPack ? `pack:${values.pack}` : values.character, (value) => {
    const character = CHARACTERS.find((one) => one === value);
    api.change(character ? { character, pack: '' } : { pack: value.slice('pack:'.length) });
  });

  const picker = el('input', { type: 'file', accept: 'image/png', multiple: true, id: 'pack-files' });
  picker.addEventListener('change', () => void add(null, [...(picker.files ?? [])]));
  const zone = el(
    'div',
    { className: 'row drop' },
    el(
      'label',
      { htmlFor: 'pack-files' },
      say('Your characters'),
      el('small', {}, say('Drop a folder or PNG files here.')),
      el('small', { className: 'warning', id: 'pack-problem' }, problem ? say(PROBLEMS[problem]) : ''),
    ),
    ...(usesPack
      ? [
          el(
            'button',
            { type: 'button', id: 'remove-pack', onclick: () => api.removePack(values.pack) },
            say('Remove "{0}"', values.pack),
          ),
        ]
      : []),
    el(
      'button',
      { type: 'button', id: 'choose-pack', onclick: () => picker.click() },
      say('Choose Files...'),
    ),
    picker,
  );
  zone.addEventListener('dragover', (event) => {
    event.preventDefault();
    zone.classList.add('over');
  });
  zone.addEventListener('dragleave', () => zone.classList.remove('over'));
  zone.addEventListener('drop', (event) => {
    event.preventDefault();
    zone.classList.remove('over');
    const { dataTransfer } = event;
    if (dataTransfer) void dropped(dataTransfer).then(({ name, files }) => add(name, files));
  });

  const builtIn = [
    ...(cat
      ? []
      : [line('hair', 'Hair', select(named(HAIRS, HAIR_NAMES), values.hair, (hair) => api.change({ hair })))]),
    line(
      'hair-color',
      cat ? 'Fur Colour' : 'Hair Colour',
      select(named(HAIR_COLORS, COLOR_NAMES), values.hairColor, (hairColor) => api.change({ hairColor })),
    ),
    line(
      'clothes',
      'Clothes',
      select(named(CLOTHES, CLOTHES_NAMES), values.clothes, (clothes) => api.change({ clothes })),
    ),
  ];
  return el(
    'section',
    {},
    el('h2', {}, say('Character')),
    el(
      'div',
      { className: 'card character' },
      ...(usesPack ? [] : [preview]),
      el('div', {}, line('character', 'Character', who), ...(usesPack ? [] : builtIn)),
      zone,
    ),
  );
}
