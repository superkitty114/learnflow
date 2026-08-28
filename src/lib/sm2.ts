/**
 * SM-2 spaced repetition (the SuperMemo 2 algorithm Anki is built on), with
 * the usual practical tweaks: a short learning phase before a card graduates,
 * and a floor on the ease factor so a hard card cannot spiral.
 */

export type Grade = 0 | 1 | 2 | 3 | 4 | 5;

export type SchedulerState = {
  ease: number;
  intervalDays: number;
  repetitions: number;
  lapses: number;
  learning: boolean;
};

export type SchedulerResult = SchedulerState & { dueAt: Date };

const MIN_EASE = 1.3;
const LEARNING_STEPS_MIN = [1, 10]; // minutes

export function schedule(state: SchedulerState, grade: Grade, now = new Date()): SchedulerResult {
  const ease = clampEase(state.ease + (0.1 - (5 - grade) * (0.08 + (5 - grade) * 0.02)));
  const failed = grade < 3;

  if (failed) {
    return {
      ease,
      intervalDays: 0,
      repetitions: 0,
      lapses: state.lapses + 1,
      learning: true,
      dueAt: addMinutes(now, LEARNING_STEPS_MIN[0]),
    };
  }

  if (state.learning) {
    const step = Math.min(state.repetitions, LEARNING_STEPS_MIN.length - 1);
    const graduating = state.repetitions >= LEARNING_STEPS_MIN.length - 1;
    if (!graduating) {
      return {
        ease,
        intervalDays: 0,
        repetitions: state.repetitions + 1,
        lapses: state.lapses,
        learning: true,
        dueAt: addMinutes(now, LEARNING_STEPS_MIN[step + 1] ?? 10),
      };
    }
    const first = grade >= 5 ? 4 : 1;
    return {
      ease,
      intervalDays: first,
      repetitions: 1,
      lapses: state.lapses,
      learning: false,
      dueAt: addDays(now, first),
    };
  }

  const interval =
    state.repetitions <= 1
      ? 6
      : Math.round(state.intervalDays * ease * (grade === 3 ? 0.85 : 1) * 100) / 100;
  const capped = Math.min(interval, 365 * 2);

  return {
    ease,
    intervalDays: capped,
    repetitions: state.repetitions + 1,
    lapses: state.lapses,
    learning: false,
    dueAt: addDays(now, capped),
  };
}

export function clampEase(ease: number) {
  return Math.max(MIN_EASE, Math.min(3.2, Math.round(ease * 100) / 100));
}

function addDays(date: Date, days: number) {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

function addMinutes(date: Date, minutes: number) {
  return new Date(date.getTime() + minutes * 60 * 1000);
}

/** Human-readable "next review" label for the answer buttons. */
export function previewInterval(state: SchedulerState, grade: Grade) {
  const next = schedule(state, grade);
  const ms = next.dueAt.getTime() - Date.now();
  const minutes = Math.round(ms / 60000);
  if (minutes < 60) return `${Math.max(1, minutes)}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.round(hours / 24);
  if (days < 31) return `${days}d`;
  const months = Math.round(days / 30);
  return months < 12 ? `${months}mo` : `${(days / 365).toFixed(1)}y`;
}
