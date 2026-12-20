/** Leaves the app for another address (Google's sign-in page). Replaceable in tests. */
export const navigationHooks = {
  assign(url: string): void {
    window.location.assign(url);
  },
};

export function navigateTo(url: string): void {
  navigationHooks.assign(url);
}
