import { t, locale, type StringKey } from '../i18n/index.js';

/**
 * Announcer (Sprint 9): a line for every match event, spoken with the browser's speech
 * synthesis in the player's language, so every string table gets a voice with no recorded
 * files. Subtitles show each line on screen (Settings → Subtitles). Lines queue; a burst keeps
 * only the newest two so the announcer never falls behind the match.
 */
export type AnnouncerLine = Extract<StringKey, `announcer.${string}`>;

export class Announcer {
  volume = 0.9;
  subtitles = false;
  private readonly caption: HTMLElement;
  private queue: string[] = [];
  private speaking = false;
  private hideTimer = 0;
  /** Lines said, for tests and the debug overlay. */
  readonly said: string[] = [];

  constructor() {
    this.caption = document.createElement('div');
    this.caption.id = 'subtitle';
    this.caption.className = 'hidden';
    this.caption.setAttribute('aria-live', 'polite');
    document.body.appendChild(this.caption);
  }

  say(key: AnnouncerLine, vars: Record<string, string | number> = {}): void {
    const text = t(key, vars);
    this.said.push(key);
    if (this.said.length > 50) this.said.shift();
    if (this.subtitles) {
      this.caption.textContent = text;
      this.caption.classList.remove('hidden');
      clearTimeout(this.hideTimer);
      this.hideTimer = window.setTimeout(() => this.caption.classList.add('hidden'), 2800);
    }
    if (this.volume <= 0 || typeof speechSynthesis === 'undefined') return;
    this.queue.push(text);
    if (this.queue.length > 2) this.queue.splice(0, this.queue.length - 2);
    if (!this.speaking) this.next();
  }

  private next(): void {
    const text = this.queue.shift();
    if (!text) {
      this.speaking = false;
      return;
    }
    this.speaking = true;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = locale() === 'xx' ? 'en' : locale();
    u.volume = this.volume;
    u.rate = 1.1;
    u.pitch = 1.15;
    u.onend = u.onerror = () => this.next();
    speechSynthesis.speak(u);
  }
}
