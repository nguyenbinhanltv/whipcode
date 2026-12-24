import type { OverlayEvent } from '../shared/types';
import type { Line, Speaker } from './voice';

/** Silence after a line before anyone may start another exchange. */
const PAUSE = 3;
/** Lets the chime ring before the bot starts talking over it. */
const AFTER_CHIME = 0.35;
/** News older than this is not worth saying any more. */
const STALE_AFTER = 6;

interface News {
  from: string;
  agent: OverlayEvent['agent'];
  line: 'cheer' | 'ask';
  notBefore: number;
  expires: number;
}

/**
 * Decides who speaks and when, so that many busy sessions do not turn into noise. Only a
 * whip, a finished turn and a question are worth a line, and one line covers them all when
 * several arrive together.
 */
export class Chatter {
  private quietUntil = 0;
  private owesReply = false;
  private news: News | null = null;

  /** `say` speaks a line and returns how many seconds it takes. */
  constructor(
    private readonly say: (speaker: Speaker, line: Line) => number,
    private readonly now = (): number => performance.now() / 1000,
  ) {}

  /** The dev cracks the whip. */
  whip(): void {
    if (this.now() < this.quietUntil) return;
    this.speak('dev', 'bark');
    this.owesReply = true;
  }

  /** The bot has landed back in its chair after the last whip of a series. */
  recovered(agent: OverlayEvent['agent'], line: 'reply' | 'refuse' = 'reply'): void {
    if (!this.owesReply) return;
    this.owesReply = false;
    this.speak(agent, line);
  }

  /** The bot answers something you just did to it, so this does not wait. */
  react(agent: OverlayEvent['agent'], line: 'refuse' | 'thanks'): void {
    this.owesReply = false;
    this.speak(agent, line);
  }

  /** A session reports in. */
  hear({ agent, session, state, label }: OverlayEvent): void {
    const from = `${agent}/${session}`;
    // Whatever this session was about to say is out of date now.
    if (this.news?.from === from) this.news = null;
    const line = state === 'done' ? 'cheer' : state === 'idle' && label ? 'ask' : null;
    if (line === null) return;
    // Someone waiting for you matters more than someone who is finished.
    if (line === 'cheer' && this.news?.line === 'ask') return;
    const now = this.now();
    this.news = { from, agent, line, notBefore: now + AFTER_CHIME, expires: now + STALE_AFTER };
  }

  update(): void {
    const { news } = this;
    if (!news) return;
    const now = this.now();
    if (now > news.expires) this.news = null;
    else if (now >= news.notBefore && now >= this.quietUntil && !this.owesReply) {
      this.news = null;
      this.speak(news.agent, news.line);
    }
  }

  private speak(speaker: Speaker, line: Line): void {
    this.quietUntil = this.now() + this.say(speaker, line) + PAUSE;
  }
}
