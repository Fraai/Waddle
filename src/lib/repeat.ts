// Simple interval repeat — no separate recurring-series concept. A task
// carries its own repeat_rule; completing one (with a due date) spawns the
// next occurrence as an ordinary new task. Undoing a completion, deleting an
// occurrence, or editing one doesn't touch any other occurrence — they're
// independent from the moment they're created.
//
// Monthly anchors of 29–31 are encoded as "monthly:N" in repeat_rule so a
// clamped occurrence (Jan 31 -> Feb 28) still rolls to Mar 31 next time.
// All date arithmetic is UTC on YYYY-MM-DD strings: date-only tasks have no
// timezone or DST offset, and UTC keeps results independent of host TZ.
export const CUSTOM_REPEAT_RE = /^every:([1-9][0-9]*):days$/;
export const MONTHLY_ANCHOR_RE = /^monthly:([1-9]|[12][0-9]|3[01])$/;

export function isValidRepeatRule(value: string): boolean {
  return value === 'daily' || value === 'weekly' || value === 'monthly'
    || MONTHLY_ANCHOR_RE.test(value) || CUSTOM_REPEAT_RE.test(value);
}

export function repeatRuleLabel(rule: string): string {
  if (rule === 'daily') return 'Daily';
  if (rule === 'weekly') return 'Weekly';
  if (rule === 'monthly') return 'Monthly';
  const monthlyAnchor = rule.match(MONTHLY_ANCHOR_RE);
  if (monthlyAnchor) return `Monthly (day ${monthlyAnchor[1]})`;
  const match = rule.match(CUSTOM_REPEAT_RE);
  if (match) return `Every ${match[1]} days`;
  return rule;
}

function daysInUTCMonth(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

/** Rolls a YYYY-MM-DD date forward by a repeat rule. */
export function nextDueDate(dueDate: string, rule: string): string {
  const [y, m, d] = dueDate.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));

  if (rule === 'daily') {
    date.setUTCDate(date.getUTCDate() + 1);
  } else if (rule === 'weekly') {
    date.setUTCDate(date.getUTCDate() + 7);
  } else if (rule === 'monthly' || MONTHLY_ANCHOR_RE.test(rule)) {
    const anchorMatch = rule.match(MONTHLY_ANCHOR_RE);
    const anchor = anchorMatch ? Number(anchorMatch[1]) : d;
    const targetMonth = date.getUTCMonth() + 1;
    date.setUTCMonth(targetMonth, Math.min(anchor, daysInUTCMonth(date.getUTCFullYear(), targetMonth)));
  } else {
    const match = rule.match(CUSTOM_REPEAT_RE);
    date.setUTCDate(date.getUTCDate() + (match ? Number(match[1]) : 1));
  }

  return date.toISOString().slice(0, 10);
}

/** Computes both the next due date and the rule to carry onto the next occurrence. */
export function nextOccurrence(dueDate: string, rule: string): { dueDate: string; repeatRule: string } {
  const anchorDay = Number(dueDate.split('-')[2]);
  const repeatRule = rule === 'monthly' && anchorDay >= 29 ? `monthly:${anchorDay}` : rule;
  return { dueDate: nextDueDate(dueDate, repeatRule), repeatRule };
}
