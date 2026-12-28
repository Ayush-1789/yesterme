/**
 * The browser's back button, which on Android is also the phone's. Every screen has a depth:
 * 0 is the title, where back leaves the game as usual. Each step deeper is one entry in the
 * browser's history, so that back can undo it.
 */
export class BackButton {
  private at: number;
  private url = location.href;
  /** On our way back through the history, which takes a moment. */
  private moving = false;

  /** depth: of what is on screen right now. onBack: goes back one step, if there is one. */
  constructor(private readonly depth: () => number, private readonly onBack: () => void) {
    // After a reload the title is up again, whatever was open before.
    this.at = depthIn(history.state);
    addEventListener('popstate', (e) => {
      this.at = depthIn(e.state);
      // Each entry remembers the address from when it was made.
      if (location.href !== this.url) history.replaceState(e.state, '', this.url);
      if (this.moving) this.moving = false;
      else this.onBack();
      this.sync();
    });
  }

  /** Call whenever another screen comes up. */
  sync(): void {
    if (this.moving) return;
    const depth = this.depth();
    while (this.at < depth) history.pushState({ depth: ++this.at }, '');
    if (this.at > depth) {
      this.moving = true;
      history.go(depth - this.at);
    }
  }

  /** Changes the address without going anywhere. */
  setUrl(url: string): void {
    history.replaceState(history.state, '', url);
    this.url = location.href;
  }
}

const depthIn = (state: unknown): number => Number((state as { depth?: number } | null)?.depth) || 0;
