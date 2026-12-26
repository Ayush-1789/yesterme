import { el } from './dom';

/** Chrome's offer to install, which we may only repeat when somebody asks for it. */
interface InstallPrompt extends Event {
  prompt(): Promise<unknown>;
}

/** iPhones and iPads. iPads say they are Macs. */
export const isApple = (): boolean => /iPhone|iPad|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** Opened from its own icon. Full screen from a button looks the same to the browser, but has an element. */
export const isInstalled = (): boolean =>
  (navigator as Navigator & { standalone?: boolean }).standalone === true
  || (matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches)
  && !document.fullscreenElement;

/** Lets you put the game on your home screen, and lets it open without a connection. */
export function bindInstall(): void {
  const button = el<HTMLButtonElement>('install');
  const note = el('install-note');
  // These never offer it by themselves.
  const apple = isApple();
  const done = isInstalled();
  let offer: InstallPrompt | null = null;

  const sync = () => {
    button.hidden = !offer;
    note.textContent = done ? 'You are playing the installed app.'
      : offer ? 'Opens full screen from its own icon, also without a connection.'
      : apple ? 'In Safari, tap Share, then Add to Home Screen.'
      : 'Open your browser’s menu, then choose Install app or Add to Home screen.';
  };
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    offer = e as InstallPrompt;
    sync();
  });
  addEventListener('appinstalled', () => {
    offer = null;
    sync();
    note.textContent = 'Installed. Look for the Yesterme icon.';
  });
  button.addEventListener('click', () => {
    void offer?.prompt();
    offer = null; // it can only be used once
    sync();
  });
  sync();

  if (import.meta.env.PROD && 'serviceWorker' in navigator && window.top === window) {
    // After loading, so it never competes with the game for the connection.
    const register = () => void navigator.serviceWorker.register('./sw.js').catch(() => {});
    if (document.readyState === 'complete') register();
    else addEventListener('load', register);
  }
}
