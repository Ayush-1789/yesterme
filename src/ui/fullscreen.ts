import { el } from './dom';
import { isApple, isInstalled } from './install';
import { loadFullscreenTip, saveFullscreenTip } from './storage';

/** Fills the screen, and on Android turns it sideways too. Only works right after a tap. */
export async function goFullscreen(): Promise<void> {
  try {
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    const turn = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    if (document.body.classList.contains('touch')) await turn.lock?.('landscape');
    // Otherwise Esc would end full screen every time you pause. Holding it still does. Chrome and Edge only.
    else await (navigator as Navigator & { keyboard?: { lock?: (keys: string[]) => Promise<void> } }).keyboard?.lock?.(['Escape']);
  } catch {
    // Refused: the game goes on as it is.
  }
}

/** On phones, offers full screen as the first thing you see, and again if you drop out of it. */
export class FullscreenTip {
  private readonly box = el('fullscreen-tip');
  private opener: HTMLElement | null = null;
  /** Said no: then not again on this visit. */
  private declined = false;

  constructor() {
    el('fullscreen-go').addEventListener('click', () => {
      this.close();
      void goFullscreen();
    });
    el('fullscreen-no').addEventListener('click', () => {
      this.declined = true;
      // There is nothing to tap on an iPhone, only something to read. Once is enough.
      if (!document.fullscreenEnabled) saveFullscreenTip();
      this.close();
    });
    document.addEventListener('fullscreenchange', () => {
      if (document.fullscreenElement) this.close();
    });
  }

  get isOpen(): boolean {
    return !this.box.hidden;
  }

  /** left: you were in full screen a moment ago. */
  offer(left = false): void {
    if (this.declined || document.fullscreenElement || isInstalled() || window.top !== window) return;
    if (!document.body.classList.contains('touch')) return;
    const can = document.fullscreenEnabled;
    if (!can && (!isApple() || loadFullscreenTip())) return;
    el('fullscreen-title').textContent = left ? 'You left full screen' : 'Yesterme feels better in full screen';
    el('fullscreen-text').textContent = can
      ? left ? 'Your run is paused. Jump back in with the whole screen.' : 'No browser bars, a bigger arena and more room for your thumbs.'
      : 'iPhones only allow this from the Home Screen. In Safari, tap Share, then Add to Home Screen, and open Yesterme from there.';
    el('fullscreen-go').hidden = !can;
    el('fullscreen-no').textContent = can ? 'Not now' : 'Got it';
    this.opener = document.activeElement as HTMLElement | null;
    this.box.hidden = false;
    el('frame').inert = true;
    el(can ? 'fullscreen-go' : 'fullscreen-no').focus();
  }

  close(): void {
    if (!this.isOpen) return;
    this.box.hidden = true;
    el('frame').inert = false;
    this.opener?.focus();
  }
}
