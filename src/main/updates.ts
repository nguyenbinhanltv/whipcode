import { app, net } from 'electron';
import { isNewer } from './version';

const REPO = 'nguyenbinhanltv/whipcode';
export const DOWNLOAD_PAGE = `https://github.com/${REPO}/releases/latest`;

/** The newer version's number, or null when this is the latest. Only runs when the user asks. */
export async function findUpdate(): Promise<string | null> {
  const response = await net.fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(10_000),
  });
  if (response.status === 404) return null; // nothing released yet
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  const { tag_name: tag } = (await response.json()) as { tag_name?: unknown };
  if (typeof tag !== 'string') throw new Error('GitHub sent no version');
  return isNewer(tag, app.getVersion()) ? tag.replace(/^v/, '') : null;
}
