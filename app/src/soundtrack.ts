import { inSongs, type Plan } from './beats';

/** Plays a list of songs in time with the picture. The picture leads when you scrub, the sound leads while it plays. */
export class Soundtrack {
  private el = new Audio();
  /** Which entry of the order is playing. */
  private i = -1;
  private urls: string[] = [];
  lengths: number[] = [];
  private plan: Plan = { order: [], back: 0 };
  private starts: number[] = [];
  private length = 0;
  back: number | null = 0;
  private starting = false;
  /** Where in the songs the trip starts. Below zero, the music begins later. */
  offset = 0;
  volume = 0.8;
  /** The browser wants a tap before it will make a sound. */
  blocked = false;

  /** Set when somebody has gone to another moment. Nothing else moves a playing song: the pictures catch up with it. */
  moved = false;

  constructor() {
    this.el.preload = 'auto';
    this.el.addEventListener('ended', () => { const n = this.i + 1 < this.plan.order.length ? this.i + 1 : this.plan.back; if (this.on && n !== null) { this.cue(n, 0); this.start(); } });
  }
  get on() { return this.length > 0; }
  set(songs: { blob: Blob; duration: number }[], plan: Plan) {
    this.hold();
    this.urls.forEach(u => URL.revokeObjectURL(u));
    this.urls = songs.map(s => URL.createObjectURL(s.blob));
    this.lengths = songs.map(s => s.duration);
    this.arrange(plan);
    this.i = -1; this.offset = 0; this.blocked = false; this.moved = false;
    if (!songs.length) this.el.removeAttribute('src');
  }
  /** Changes what comes next, without touching what is playing. */
  arrange(plan: Plan) {
    const now = this.plan.order[this.i];
    this.plan = plan; this.length = 0;
    this.starts = plan.order.map(s => { const at = this.length; this.length += this.lengths[s]; return at; });
    this.back = plan.back === null ? null : this.starts[plan.back] ?? 0;
    if (this.i < 0) return;
    if (this.el.ended) this.moved = true;
    this.i = plan.order.indexOf(now);
  }
  /** How far through the songs it is, if it has begun. */
  get reached() { return this.i < 0 ? null : this.starts[this.i] + this.el.currentTime; }
  /** How long once round the songs takes from here, or 0 if they do not go round. */
  round(from: number) { return this.back === null || from < this.back ? 0 : this.length - this.back; }
  /** Where a time falls in the songs, going round if they do. */
  at(t: number) { return inSongs({ length: this.length, back: this.back }, t); }
  private cue(i: number, at: number) {
    if (this.i < 0 || this.plan.order[i] !== this.plan.order[this.i]) this.el.src = this.urls[this.plan.order[i]];
    this.i = i;
    this.el.currentTime = at;
  }
  private start() {
    if (this.starting) return;
    this.starting = true;
    this.el.play().then(() => { this.blocked = false; }, e => { this.blocked = e?.name === 'NotAllowedError'; }).finally(() => { this.starting = false; });
  }
  /** Let a tap unlock the sound again. */
  retry() { this.blocked = false; }
  hold() { if (!this.el.paused) this.el.pause(); }

  /**
   * Called every frame with the seconds since the trip started. Returns how far the sound is ahead,
   * for the picture to drift towards, or null when it has just been cued.
   */
  follow(seconds: number, fade = 1): number | null {
    if (!this.on) this.hold();
    if (!this.on || this.blocked) return null;
    this.el.volume = Math.max(0, Math.min(1, this.volume * fade));
    const at = this.at(seconds + this.offset);
    // Before the first song, or after the last.
    if (at === null || at < 0) { this.hold(); this.moved = true; return null; }
    let ahead = (this.i < 0 ? -1e9 : this.starts[this.i] + this.el.currentTime) - at;
    if (this.back !== null && this.i >= 0) { const round = this.length - this.back; if (ahead > round / 2 && at >= this.back) ahead -= round; else if (ahead < -round / 2 && at + ahead >= this.back) ahead += round; }
    if (this.el.paused || this.moved || this.i < 0) {
      // At the end of a song, what comes next is already on its way.
      if (this.starting || (this.el.ended && !this.moved)) return null;
      if (this.i < 0 || (this.moved && Math.abs(ahead) > 0.06)) {
        let i = this.starts.length - 1;
        while (i > 0 && at < this.starts[i]) i--;
        this.cue(i, at - this.starts[i]);
      }
      this.moved = false;
      this.start();
      return null;
    }
    return ahead;
  }
}
