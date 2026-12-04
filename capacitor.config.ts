import type { CapacitorConfig } from '@capacitor/cli';

const isBeta = process.env.VITE_APP_CHANNEL === 'beta';

const config: CapacitorConfig = {
  appId: isBeta ? 'com.solv.app.beta' : 'com.solv.app',
  appName: 'solv',
  webDir: 'dist-native',
  server: {
    androidScheme: 'https',
    hostname: 'app.solv.local',
  },
  android: {
    allowMixedContent: false,
    backgroundColor: '#000000',
  },
  plugins: {
    LocalNotifications: {
      smallIcon: 'ic_launcher_foreground',
      iconColor: '#10b981',
    },
  },
};

export default config;
