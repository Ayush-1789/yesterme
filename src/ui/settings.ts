import { el } from './dom';

const TABS = ['controls', 'sound', 'screen', 'feedback'] as const;
type Tab = (typeof TABS)[number];

/** The pages behind the small buttons on the title and pause screens. */
export class SettingsMenu {
  private opener: HTMLElement | null = null;
  /** After it has opened or closed. */
  onChange = (): void => {};

  constructor() {
    for (const tab of TABS) {
      el(`open-${tab}`).addEventListener('click', (e) => {
        this.opener = e.currentTarget as HTMLElement;
        this.open(tab);
      });
      el(`tab-${tab}`).addEventListener('click', () => this.open(tab));
    }
    el('settings-tabs').addEventListener('keydown', (e) => {
      const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!step) return;
      const tabs = TABS.filter((t) => !el(`tab-${t}`).hidden);
      const at = tabs.findIndex((t) => el(`tab-${t}`) === document.activeElement);
      this.open(tabs[(at + step + tabs.length) % tabs.length]!);
    });
    el('settings-back').addEventListener('click', () => this.close());
  }

  get isOpen(): boolean {
    return !el('settings').hidden;
  }

  open(tab: Tab): void {
    el('settings').hidden = false;
    // The screen behind must not take clicks, Tab or number keys meanwhile.
    el('panel').inert = true;
    for (const t of TABS) {
      const on = t === tab;
      el(`page-${t}`).hidden = !on;
      el(`tab-${t}`).setAttribute('aria-selected', String(on));
      el(`tab-${t}`).tabIndex = on ? 0 : -1;
    }
    el(`tab-${tab}`).focus();
    this.onChange();
  }

  close(): void {
    if (!this.isOpen) return;
    el('settings').hidden = true;
    el('panel').inert = false;
    this.opener?.focus();
    this.onChange();
  }
}
