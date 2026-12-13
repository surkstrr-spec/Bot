import type { CapacitorConfig } from '@capacitor/cli';
const config: CapacitorConfig = {
  appId: 'app.pocketbots.lite',
  appName: 'PocketBots',
  webDir: 'dist',
  // Native HTTP: model APIs are called without browser CORS limits.
  plugins: { CapacitorHttp: { enabled: true } },
};
export default config;
