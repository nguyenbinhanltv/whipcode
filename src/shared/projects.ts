/** What you have decided about a project, for all its sessions. */

/** Always at a desk, never heard, or not shown at all. */
export const PROJECT_MARKS = ['pinned', 'muted', 'hidden'] as const;
export type ProjectMark = (typeof PROJECT_MARKS)[number];

export const PROJECT_COLORS = {
  red: '#d1435b',
  yellow: '#b5820f',
  green: '#2f9455',
  teal: '#1b8c92',
  blue: '#3b78d8',
  purple: '#8a56d6',
  pink: '#cc4c98',
} as const;
export type ProjectColor = keyof typeof PROJECT_COLORS;

export interface ProjectRule {
  mark?: ProjectMark;
  color?: ProjectColor;
}
export type ProjectRules = Record<string, ProjectRule>;

const MAX_RULES = 200;

/** The rule for a project. Any name is possible, also `constructor`. */
export const ruleFor = (rules: ProjectRules, project: string | null | undefined): ProjectRule =>
  (project && Object.hasOwn(rules, project) && rules[project]) || {};

/** Keeps what makes sense, and drops projects that nothing was decided about. */
export function parseRules(raw: unknown): ProjectRules {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  const rules = Object.entries(raw).flatMap(([project, rule]): [string, ProjectRule][] => {
    const { mark, color } = (rule ?? {}) as Record<string, unknown>;
    const known = PROJECT_MARKS.find((one) => one === mark);
    const colors = Object.keys(PROJECT_COLORS) as ProjectColor[];
    const shade = colors.find((one) => one === color);
    if (project === '' || (!known && !shade)) return [];
    return [[project, { ...(known ? { mark: known } : {}), ...(shade ? { color: shade } : {}) }]];
  });
  return Object.fromEntries(rules.slice(0, MAX_RULES));
}
