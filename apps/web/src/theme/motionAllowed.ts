/** Whether things may move: the app's switch is on and the system does not ask for less motion. */
export function motionAllowed(): boolean {
  if (document.documentElement.dataset['motion'] === 'off') return false;
  return !(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
}
