// Reminder planning: times derived from the user's meal times (30 minutes before / after).
import { S, timePhrase } from './i18n.js';

export const MEAL_FOR_SLOT = { morning: 'breakfast', afternoon: 'lunch', night: 'dinner' };
export const MEAL_DEFAULT_OPTIONS = {
  breakfast: [360, 390, 420, 450, 480, 510, 540, 570, 600],
  lunch: [720, 750, 780, 810, 840, 870, 900],
  dinner: [1140, 1170, 1200, 1230, 1260, 1290, 1320],
};

export function isActive(m, dayMs) {
  if (!m.durationDays || !m.startDay) return true;
  return dayMs < m.startDay + m.durationDays * 86400000;
}

/** Only ask for the meals that are actually needed and not yet known. */
export function neededMeals(meds, meals = {}) {
  const need = new Set();
  meds.forEach((m) => {
    if (m.status === 'unclear') return;
    Object.entries(m.slots || {}).forEach(([k, v]) => v && need.add(MEAL_FOR_SLOT[k]));
    if (m.hs) need.add('dinner');
  });
  return ['breakfast', 'lunch', 'dinner'].filter((k) => need.has(k) && meals[k] == null);
}

const offset = (food) => (food === 'before' || food === 'empty' ? -30 : food === 'after' ? 30 : 0);

/** Returns [{minutes, slot, items:[{medId, name, qty, form, food}]}] sorted by time. SOS meds are never scheduled. */
export function derivePlan(meds, meals) {
  const map = new Map();
  const add = (min, slot, m) => {
    if (!map.has(min)) map.set(min, { minutes: min, slot, items: [] });
    map.get(min).items.push({ medId: m.id, name: m.name, qty: m.qty || 1, form: m.form, food: m.food });
  };
  meds.forEach((m) => {
    if (m.status === 'unclear') return;
    ['morning', 'afternoon', 'night'].forEach((k) => {
      const meal = meals[MEAL_FOR_SLOT[k]];
      if (m.slots?.[k] && meal != null) add(meal + offset(m.food), k, m);
    });
    if (m.hs && meals.dinner != null) add(meals.dinner + 60, 'night', m);
  });
  return [...map.values()].sort((a, b) => a.minutes - b.minutes);
}

export function planReadback(plan, lang) {
  const T = S[lang];
  return [T.planIntro, ...plan.map((p) => `${timePhrase(p.minutes, lang)}: ${p.items.map((i) => i.name).join(', ')}${T.stop}`), T.planOk];
}

export const dayStart = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
export const dayKey = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };

/** Concrete doses for one calendar day, skipping medicines whose course has ended. */
export function dosesForDay(plan, meds, ms) {
  const start = dayStart(ms);
  return plan
    .map((p) => ({ ...p, items: p.items.filter((it) => { const m = meds.find((x) => x.id === it.medId); return m && isActive(m, start); }) }))
    .filter((p) => p.items.length)
    .map((p) => ({ id: `${dayKey(start)}@${p.minutes}`, at: start + p.minutes * 60000, slot: p.slot, minutes: p.minutes, items: p.items }));
}

export function callScript(dose, profile, lang) {
  const T = S[lang];
  const items = dose.items.map((i) => T.callItem(i.name, T.qty(i.qty, i.form), i.food ? T.food[i.food] : ''));
  return T.call(profile.name, T.slot[dose.slot], items);
}
