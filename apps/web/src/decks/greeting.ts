import type { SayingPool } from '../theme/sayings';

/** Greeting for the hour on the user's clock; night shifts are normal here. */
export function greetingPool(hour: number): SayingPool {
  if (hour >= 5 && hour < 11) return 'greetMorning';
  if (hour >= 11 && hour < 18) return 'greetDay';
  if (hour >= 18 && hour < 23) return 'greetEvening';
  return 'greetNight';
}

let shown: { pool: SayingPool; text: string } | undefined;

/** The same greeting until the time of day changes, not a new one with every visit of the page. */
export function currentGreeting(hour: number, say: (pool: SayingPool) => string): string {
  const pool = greetingPool(hour);
  if (shown?.pool !== pool) shown = { pool, text: say(pool) };
  return shown.text;
}
