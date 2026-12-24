/** Small helpers to build the settings page. They know nothing about the settings themselves. */

type Child = Node | string;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  set: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const element = Object.assign(document.createElement(tag), set);
  element.append(...children);
  return element;
}

export const card = (...rows: (HTMLElement | null)[]): HTMLElement =>
  el('div', { className: 'card' }, ...rows.filter((row) => row !== null));

export function checkbox(checked: boolean, onChange: (checked: boolean) => void): HTMLInputElement {
  const box = el('input', { type: 'checkbox', checked });
  box.addEventListener('change', () => onChange(box.checked));
  return box;
}

export function select<T extends string | number>(
  options: readonly (readonly [T, string])[],
  current: T,
  onChange: (value: T) => void,
): HTMLSelectElement {
  const list = el('select', {}, ...options.map(([value, text]) => new Option(text, String(value))));
  list.value = String(current);
  list.addEventListener('change', () => {
    const chosen = options.find(([value]) => String(value) === list.value);
    if (chosen) onChange(chosen[0]);
  });
  return list;
}
