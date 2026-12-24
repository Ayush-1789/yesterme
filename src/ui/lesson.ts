import { LESSONS, type Practice } from '../sim/practice';

const el = (id: string): HTMLElement => document.getElementById(id)!;

/** What to say in each lesson. Text in [brackets] is shown as a key. */
function words(p: Practice, fireKey: string | null, touch: boolean): { title: string; hint: string } {
  switch (p.lesson) {
    case 'move':
      return { title: 'Fly around', hint: touch ? 'Put your left thumb down and drag it.' : '[W] [A] [S] [D] to move' };
    case 'shoot':
      return {
        title: `Smash ${Math.max(0, 3 - p.progress)} glowing cores`,
        hint: touch
          ? 'Hold [Fire] to shoot the nearest one, or drag it to aim. Your shots fall short, so get close.'
          : `Aim with the mouse and hold the [left button]${
          fireKey ? ` or [${fireKey}]` : ''
        }. Your shots fall short, so get close.`,
      };
    case 'dash':
      return {
        title: 'Dash through the wall of bullets',
        hint: p.wallHits === 0
          ? `${touch ? 'Tap [Dash]' : 'Press [Space]'} while moving. Nothing can hurt you during a dash.`
          : `Almost! Fly at the wall and ${touch ? 'tap [Dash]' : 'press [Space]'} just before it reaches you.`,
      };
    case 'record':
      return {
        title: `Recording you: ${p.recordingLeft}`,
        hint: 'Smash as many cores as you can. Remember what you do here.',
      };
    case 'ghost':
      return {
        title: 'That’s you, from a moment ago',
        hint: 'Your ghost repeats everything you just did, shots included. Hunt it down.',
      };
    case 'ultimate':
      return {
        title: 'Unleash your ultimate',
        hint: `Near misses and kills charge it. Fly near your ghost and ${touch ? 'tap [Ultimate]' : 'press [E]'}.`,
      };
    case 'done':
      return { title: '', hint: '' };
  }
}

/** The tutorial's instructions, across the top of the arena. */
export class LessonView {
  private shown = '';

  show(p: Practice, fireKey: string | null, touch: boolean): void {
    const { title, hint } = words(p, fireKey, touch);
    const key = `${p.lesson}|${title}|${hint}`;
    if (key === this.shown) return;
    this.shown = key;
    el('lesson').hidden = false;
    el('lesson').classList.toggle('recording', p.lesson === 'record');
    el('lesson-title').textContent = title;
    el('lesson-hint').replaceChildren(
      ...hint.split(/(\[[^\]]+\])/).map((part) => {
        if (!part.startsWith('[')) return part;
        const kbd = document.createElement('kbd');
        kbd.textContent = part.slice(1, -1);
        return kbd;
      }),
    );
    const at = LESSONS.indexOf(p.lesson);
    const total = LESSONS.length - 1;
    el('lesson-step').textContent = `${Math.min(at + 1, total)} of ${total}`;
  }

  hide(): void {
    this.shown = '';
    el('lesson').hidden = true;
  }
}
