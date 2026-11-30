// Reminder-call state machine. Pure and clock-injected so it can be tested and fast-forwarded.
// pending --tick--> calling --taken--> taken
//                           --snooze--> pending (+15 min, attempts reset)
//                           --no_answer--> pending (+10 min) ... after 3 attempts -> missed
// Caregiver is alerted when `threshold` doses in a row are missed.

export function createReminderEngine({ threshold = 2, retryGapMin = 10, snoozeMin = 15, maxAttempts = 3, onCall, onLog, onCaregiverAlert } = {}) {
  const doses = new Map();
  let consecutiveMissed = 0;
  const log = (e) => onLog && onLog(e);

  return {
    load(list, statuses = {}) {
      list.forEach((d) => {
        if (doses.has(d.id)) return;
        const st = statuses[d.id];
        doses.set(d.id, { ...d, status: st || 'pending', attempts: 0, nextAt: d.at });
      });
    },
    tick(now) {
      const out = [];
      for (const d of doses.values()) {
        if (d.status === 'pending' && d.nextAt <= now) {
          d.status = 'calling'; d.attempts++;
          out.push(d);
          log({ type: 'call', doseId: d.id, attempt: d.attempts, at: now });
          onCall && onCall(d);
        }
      }
      return out;
    },
    result(id, r, now) {
      const d = doses.get(id);
      if (!d || d.status !== 'calling') return null;
      if (r === 'taken') {
        d.status = 'taken'; consecutiveMissed = 0;
        log({ type: 'taken', doseId: id, at: now, items: d.items });
      } else if (r === 'snooze') {
        d.status = 'pending'; d.attempts = 0; d.nextAt = now + snoozeMin * 60000;
        log({ type: 'snoozed', doseId: id, at: now, until: d.nextAt });
      } else if (d.attempts >= maxAttempts) {
        d.status = 'missed'; consecutiveMissed++;
        log({ type: 'missed', doseId: id, at: now, items: d.items });
        if (consecutiveMissed >= threshold) {
          onCaregiverAlert && onCaregiverAlert({ dose: d, missedCount: consecutiveMissed, at: now });
          log({ type: 'caregiver_alert', doseId: id, at: now });
          consecutiveMissed = 0;
        }
      } else {
        d.status = 'pending'; d.nextAt = now + retryGapMin * 60000;
        log({ type: 'no_answer', doseId: id, at: now, retryAt: d.nextAt });
      }
      return d.status;
    },
    nextEventAt() {
      let min = Infinity;
      for (const d of doses.values()) if (d.status === 'pending') min = Math.min(min, d.nextAt);
      return min === Infinity ? null : min;
    },
    get(id) { return doses.get(id); },
    list() { return [...doses.values()].sort((a, b) => a.at - b.at); },
  };
}
