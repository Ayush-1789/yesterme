import { describe, expect, it } from 'vitest';
import { OUTSIDE } from '../src/config/outside';
import { campaignIn, crashText, hitUrl } from '../src/report/counter';
import { parseForm } from '../src/report/feedback';

const FORM = 'https://docs.google.com/forms/d/e/1FAIpQL_a-b/viewform';

describe('the feedback form', () => {
  it('is read from its pre-filled link, in any order', () => {
    expect(parseForm(`${FORM}?usp=pp_url&entry.22=rating&entry.1=Message&entry.333=details\n`)).toEqual({
      url: 'https://docs.google.com/forms/d/e/1FAIpQL_a-b/formResponse',
      fields: { message: 'entry.1', rating: 'entry.22', details: 'entry.333' },
    });
  });

  it('is filled in with a link that works, or left empty', () => {
    if (OUTSIDE.feedbackForm) expect(parseForm(OUTSIDE.feedbackForm)).not.toBeNull();
  });

  it('is switched off by anything else', () => {
    for (const link of ['', FORM, `${FORM}?entry.1=message&entry.2=rating`, 'https://example.com/viewform?entry.1=message&entry.2=rating&entry.3=details']) {
      expect(parseForm(link)).toBeNull();
    }
  });
});

describe('the counts', () => {
  it('say what happened', () => {
    const url = new URL(hitUrl('mine', { path: 'classic/hard/round-3', event: true }));
    expect(url.origin + url.pathname).toBe('https://mine.goatcounter.com/count');
    expect(url.searchParams.get('p')).toBe('classic/hard/round-3');
    expect(url.searchParams.get('e')).toBe('true');
  });

  it('leave out room codes and challenges', () => {
    expect(campaignIn('?room=ABCD&run=xyz&utm_source=reels&ref=friend')).toBe('utm_source=reels&ref=friend');
    expect(campaignIn('?room=ABCD')).toBe('');
    expect(crashText(new TypeError('no'), 'https://a.io/yesterme/assets/index-1.js:3:14')).toBe('TypeError: no at index-1.js:3:14');
    expect(crashText('Failed to load https://a.io/x.js?room=ABCD now')).toBe('Failed to load x.js now');
    expect(crashText('Bad page https://a.io/?room=ABCD')).toBe('Bad page');
  });
});
