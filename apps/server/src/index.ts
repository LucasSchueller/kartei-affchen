export const packageName = '@kartei/server';
export { createApp, type AppDeps, type AppEnv } from './app.js';
export { loadConfig, ConfigError, type Config } from './config.js';
export type { CheckDatabase, HealthReport } from './health.js';
