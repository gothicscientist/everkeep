import { describe, expect, it } from 'vitest';
import { offlineNotes } from '../src/alerts/offlineNotes.js';
import { renderMonthlyDigestEmail } from '../src/email/templates.js';

const zone = 'America/New_York';
const EST = '-05:00';
const EDT = '-04:00';
const at = (time: string, offset = EST) => Date.parse(`${time}:00${offset}`);
const gap = (startedAt: number, endedAt?: number, deviceId = 'Front Door') => ({
  accountId: 'a', deviceId, startedAt, startExact: true, endedAt, endExact: endedAt !== undefined,
});
const month = (from: number, before: number) => ({ from, before });
const november = month(at('2026-11-01T00:00', EDT), at('2026-12-01T00:00'));
const december = month(november.before, at('2027-01-01T00:00'));
const notes = (gaps: ReturnType<typeof gap>[], when = november, timeZone = zone) =>
  offlineNotes(gaps, when, timeZone, (id) => id);

describe('offline lines in the monthly summary', () => {
  it('splits at midnight and at the end of the month', () => {
    const gaps = [
      gap(at('2026-11-30T05:00'), at('2026-11-30T21:00')),
      gap(at('2026-11-30T22:00'), at('2026-12-01T08:00')),
    ];
    expect(notes(gaps)).toEqual(['Front Door was offline 2 times on Nov 30, 2026, 18 hr in total.']);
    expect(notes(gaps, december)).toEqual([
      'Front Door was offline for 8 hr on Dec 1, 2026, continuing from the day before.',
    ]);
    // Another one later that day.
    expect(notes([...gaps, gap(at('2026-12-01T10:00'), at('2026-12-01T11:00'))], december)).toEqual([
      'Front Door was offline 2 times on Dec 1, 2026, 9 hr in total, the first continuing from the day before.',
    ]);
  });

  it('counts the real hours on the days the clocks change', () => {
    // Nov 1, 2026 has 25 hours: midnight to 8 AM is 9 hours.
    const back = gap(at('2026-10-31T23:00', EDT), at('2026-11-01T08:00'));
    expect(notes([back])).toEqual([
      'Front Door was offline for 9 hr on Nov 1, 2026, continuing from the day before.',
    ]);
    expect(notes([back], month(at('2026-10-01T00:00', EDT), november.from))).toEqual([
      'Front Door was offline for 1 hr on Oct 31, 2026.',
    ]);
    // Mar 14, 2027 has 23 hours: midnight to 8 AM is 7 hours.
    const march = month(at('2027-03-01T00:00'), at('2027-04-01T00:00', EDT));
    expect(notes([gap(at('2027-03-13T23:00'), at('2027-03-14T08:00', EDT))], march)).toEqual([
      'Front Door was offline for 1 hr on Mar 13, 2027.',
      'Front Door was offline for 7 hr on Mar 14, 2027, continuing from the day before.',
    ]);
    // Both are whole days, whatever their length.
    expect(notes([gap(at('2026-11-01T00:00', EDT), at('2026-11-02T00:00'))])).toEqual([
      'Front Door was offline all day on Nov 1, 2026.',
    ]);
    expect(notes([gap(at('2027-03-14T00:00'), at('2027-03-15T00:00', EDT))], march)).toEqual([
      'Front Door was offline all day on Mar 14, 2027.',
    ]);
    // In Havana the clocks go back at 1 AM to midnight, so midnight comes twice on Nov 1.
    const havana = [gap(at('2026-10-31T23:00', EDT), at('2026-11-01T08:00'))];
    expect(notes(havana, november, 'America/Havana')).toEqual([
      'Front Door was offline for 9 hr on Nov 1, 2026, continuing from the day before.',
    ]);
  });

  it('puts whole days in a row on one line, also while the camera is still offline', () => {
    const long = [gap(at('2026-11-05T10:00'), at('2026-11-14T08:00'))];
    expect(notes(long)).toEqual([
      'Front Door was offline for 14 hr on Nov 5, 2026.',
      'Front Door was offline all day from Nov 6, 2026 to Nov 13, 2026, continuing from the day before.',
      'Front Door was offline for 8 hr on Nov 14, 2026, continuing from the day before.',
    ]);
    const open = [gap(at('2026-11-29T18:00'))];
    expect(notes(open)).toEqual([
      'Front Door was offline for 6 hr on Nov 29, 2026.',
      'Front Door was offline all day on Nov 30, 2026, continuing from the day before.',
    ]);
    expect(notes(open, december)).toEqual([
      'Front Door was offline all day from Dec 1, 2026 to Dec 31, 2026, continuing from the day before.',
    ]);
  });

  it('names the first three and counts an outage that is left out once', () => {
    const days = ['03', '04', '05'].map((day) => gap(at(`2026-11-${day}T10:00`), at(`2026-11-${day}T11:00`)));
    const night = gap(at('2026-11-09T22:00'), at('2026-11-10T08:00'), 'Garage');
    expect(notes([...days, night])).toHaveLength(4);
    expect(notes([...days, night]).at(-1)).toBe('There was 1 more offline time.');
    // Two cameras on one night: the days are in order, and each camera has its own line.
    expect(notes([night, gap(at('2026-11-09T23:00'), at('2026-11-10T01:00'))])).toEqual([
      'Garage was offline for 2 hr on Nov 9, 2026.',
      'Front Door was offline for 1 hr on Nov 9, 2026.',
      'Garage was offline for 8 hr on Nov 10, 2026, continuing from the day before.',
      'Front Door stayed offline into Nov 10, 2026.',
    ]);
  });

  it('does not count the rest of a named outage as one more', () => {
    const days = ['03', '04'].map((day) => gap(at(`2026-11-${day}T10:00`), at(`2026-11-${day}T11:00`)));
    const night = gap(at('2026-11-09T22:00'), at('2026-11-10T08:00'), 'Garage');
    expect(notes([...days, night]).slice(2)).toEqual([
      'Garage was offline for 2 hr on Nov 9, 2026.',
      'Garage stayed offline into Nov 10, 2026.',
    ]);
    // Several hidden days: only the last one is named. Another outage is still counted.
    const week = gap(at('2026-11-09T22:00'), at('2026-11-14T08:00'), 'Garage');
    const other = gap(at('2026-11-20T10:00'), at('2026-11-20T11:00'));
    expect(notes([...days, week, other]).slice(3)).toEqual([
      'Garage stayed offline into Nov 14, 2026.',
      'There was 1 more offline time.',
    ]);
    // Two outages on the third line.
    const evening = gap(at('2026-11-09T18:00'), at('2026-11-09T19:00'), 'Garage');
    expect(notes([...days, evening, night]).slice(2)).toEqual([
      'Garage was offline 2 times on Nov 9, 2026, 3 hr in total.',
      'Garage stayed offline into Nov 10, 2026.',
    ]);
  });

  it('names the camera on every line about an outage that went on', () => {
    const day = gap(at('2026-11-03T10:00'), at('2026-11-03T11:00'));
    const garage = gap(at('2026-11-09T21:00'), at('2026-11-10T08:00'), 'Garage');
    const door = gap(at('2026-11-09T22:00'), at('2026-11-11T08:00'));
    const lines = notes([day, garage, door]);
    expect(lines).toEqual([
      'Front Door was offline for 1 hr on Nov 3, 2026.',
      'Garage was offline for 3 hr on Nov 9, 2026.',
      'Front Door was offline for 2 hr on Nov 9, 2026.',
      'Garage stayed offline into Nov 10, 2026.',
      'Front Door stayed offline into Nov 11, 2026.',
    ]);
    const url = 'https://everkeep.test';
    const { html, text } = renderMonthlyDigestEmail({
      notSaving: [],
      camerasUrl: 'https://everkeep.test/ring/linked',
      monthLabel: 'November 2026', monthCount: 1, totalSaved: 1, past180Days: 0, activeCameras: 2, failedCount: 0,
      cameraCounts: [], notes: lines, openUrl: url, failedUrl: url, emailsUrl: url, stopUrl: url,
      companyName: 'Company', postalAddress: 'Address', pc: false,
    });
    for (const line of lines.slice(3)) for (const body of [html, text]) expect(body).toContain(line);
  });
});
