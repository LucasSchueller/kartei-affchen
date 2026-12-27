/**
 * The web app also ships inside a native app (Capacitor, ADR 0028). `vite build --mode app` sets
 * these constants; in the normal web build they are `false` and `''`, so everything behind
 * `if (IS_APP)` is dropped from the bundle.
 */
export const IS_APP: boolean = __APP_SHELL__;

/** Origin of the server the packaged app talks to; `''` (same origin) on the web. */
export const SERVER_URL: string = __SERVER_URL__;
