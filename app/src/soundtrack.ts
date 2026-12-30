/** Plays a list of songs in time with the picture. The picture leads when you scrub, the sound leads while it plays. */
export class Soundtrack {
  private el = new Audio();
  private i = -1;
  private urls: string[] = [];
  private lengths: number[] = [];
  private length = 0;
  private starting = false;
  /** Where in the playlist the trip starts. */
  offset = 0;
  volume = 0.8;
  /** The browser wants a tap before it will make a sound. */
  blocked = false;

  constructor() {
    this.el.preload = 'auto';
    this.el.addEventListener('ended', () => { if (this.urls.length) { this.cue((this.i + 1) % this.urls.length, 0); this.start(); } });
  }
  get on() { return this.length > 0; }
  set(songs: { blob: Blob; duration: number }[]) {
    this.hold();
    this.urls.forEach(u => URL.revokeObjectURL(u));
    this.urls = songs.map(s => URL.createObjectURL(s.blob));
    this.lengths = songs.map(s => s.duration);
    this.length = this.lengths.reduce((a, b) => a + b, 0);
    this.i = -1; this.offset = 0; this.blocked = false;
    if (!songs.length) this.el.removeAttribute('src');
  }
  private cue(i: number, at: number) {
    if (i !== this.i) { this.i = i; this.el.src = this.urls[i]; }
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
    if (!this.on || this.blocked) return null;
    this.el.volume = Math.max(0, Math.min(1, this.volume * fade));
    let want = (((seconds + this.offset) % this.length) + this.length) % this.length;
    const now = this.i < 0 ? -1e9 : this.lengths.slice(0, this.i).reduce((a, b) => a + b, 0) + this.el.currentTime;
    let ahead = now - want;
    if (ahead > this.length / 2) ahead -= this.length; else if (ahead < -this.length / 2 && this.i >= 0) ahead += this.length;
    if (this.el.paused || Math.abs(ahead) > 0.4) {
      if (this.starting) return null;
      if (this.i < 0 || Math.abs(ahead) > 0.06) {
        let i = 0;
        while (i < this.lengths.length - 1 && want >= this.lengths[i]) want -= this.lengths[i++];
        this.cue(i, want);
      }
      this.start();
      return null;
    }
    return ahead;
  }
}
