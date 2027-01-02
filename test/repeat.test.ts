import { describe, expect, it } from 'vitest';
import { isValidRepeatRule, nextDueDate, nextOccurrence, repeatRuleLabel } from '../src/lib/repeat';

describe('isValidRepeatRule', () => {
  it('accepts the fixed rules and a valid custom interval', () => {
    expect(isValidRepeatRule('daily')).toBe(true);
    expect(isValidRepeatRule('weekly')).toBe(true);
    expect(isValidRepeatRule('monthly')).toBe(true);
    expect(isValidRepeatRule('monthly:31')).toBe(true);
    expect(isValidRepeatRule('monthly:29')).toBe(true);
    expect(isValidRepeatRule('every:3:days')).toBe(true);
    expect(isValidRepeatRule('every:1:days')).toBe(true);
  });

  it('rejects garbage and a zero/negative custom interval', () => {
    expect(isValidRepeatRule('yearly')).toBe(false);
    expect(isValidRepeatRule('monthly:0')).toBe(false);
    expect(isValidRepeatRule('monthly:32')).toBe(false);
    expect(isValidRepeatRule('monthly:31:extra')).toBe(false);
    expect(isValidRepeatRule('every:0:days')).toBe(false);
    expect(isValidRepeatRule('every:-1:days')).toBe(false);
    expect(isValidRepeatRule('every:abc:days')).toBe(false);
    expect(isValidRepeatRule('')).toBe(false);
  });
});

describe('repeatRuleLabel', () => {
  it('labels each rule', () => {
    expect(repeatRuleLabel('daily')).toBe('Daily');
    expect(repeatRuleLabel('weekly')).toBe('Weekly');
    expect(repeatRuleLabel('monthly')).toBe('Monthly');
    expect(repeatRuleLabel('monthly:31')).toBe('Monthly (day 31)');
    expect(repeatRuleLabel('every:5:days')).toBe('Every 5 days');
  });
});

describe('nextDueDate', () => {
  it('rolls forward by the fixed intervals', () => {
    expect(nextDueDate('2026-03-10', 'daily')).toBe('2026-03-11');
    expect(nextDueDate('2026-03-10', 'weekly')).toBe('2026-03-17');
    expect(nextDueDate('2026-03-10', 'every:3:days')).toBe('2026-03-13');
  });

  it('rolls monthly forward on a normal day', () => {
    expect(nextDueDate('2026-03-10', 'monthly')).toBe('2026-04-10');
  });

  it('clamps monthly to the target month\'s last day instead of overflowing', () => {
    // Jan 31 + 1 month would naively become "Feb 31" -> Mar 3; should clamp
    // to Feb 28 (2026 is not a leap year).
    expect(nextDueDate('2026-01-31', 'monthly')).toBe('2026-02-28');
  });

  it('clamps monthly correctly across a leap year', () => {
    expect(nextDueDate('2028-01-31', 'monthly')).toBe('2028-02-29');
  });

  it('rolls a daily task over a year boundary', () => {
    expect(nextDueDate('2026-12-31', 'daily')).toBe('2027-01-01');
  });

  it('preserves the original monthly anchor day across clamped months', () => {
    // Jan 31 -> Feb 28 -> Mar 31 -> Apr 30 -> May 31, not Mar 28 / Apr 28.
    expect(nextOccurrence('2026-01-31', 'monthly')).toEqual({ dueDate: '2026-02-28', repeatRule: 'monthly:31' });
    expect(nextOccurrence('2026-02-28', 'monthly:31')).toEqual({ dueDate: '2026-03-31', repeatRule: 'monthly:31' });
    expect(nextOccurrence('2026-03-31', 'monthly:31')).toEqual({ dueDate: '2026-04-30', repeatRule: 'monthly:31' });
    expect(nextOccurrence('2026-04-30', 'monthly:31')).toEqual({ dueDate: '2026-05-31', repeatRule: 'monthly:31' });
  });

  it('preserves the 29th anchor across leap and non-leap Februaries', () => {
    expect(nextOccurrence('2028-01-29', 'monthly')).toEqual({ dueDate: '2028-02-29', repeatRule: 'monthly:29' });
    expect(nextOccurrence('2028-02-29', 'monthly:29')).toEqual({ dueDate: '2028-03-29', repeatRule: 'monthly:29' });
    expect(nextOccurrence('2029-01-29', 'monthly')).toEqual({ dueDate: '2029-02-28', repeatRule: 'monthly:29' });
    expect(nextOccurrence('2029-02-28', 'monthly:29')).toEqual({ dueDate: '2029-03-29', repeatRule: 'monthly:29' });
  });

  it('leaves non-monthly rules unchanged', () => {
    expect(nextOccurrence('2026-03-10', 'weekly')).toEqual({ dueDate: '2026-03-17', repeatRule: 'weekly' });
    expect(nextOccurrence('2026-03-31', 'daily')).toEqual({ dueDate: '2026-04-01', repeatRule: 'daily' });
  });

  it('uses UTC date arithmetic across DST transitions and year boundaries', () => {
    // Europe/Brussels DST spring-forward (Mar 29) and fall-back (Oct 25).
    expect(nextDueDate('2026-03-28', 'daily')).toBe('2026-03-29');
    expect(nextDueDate('2026-03-29', 'daily')).toBe('2026-03-30');
    expect(nextDueDate('2026-10-24', 'daily')).toBe('2026-10-25');
    expect(nextDueDate('2026-10-25', 'daily')).toBe('2026-10-26');
    expect(nextDueDate('2026-12-31', 'monthly:31')).toBe('2027-01-31');
  });
});
