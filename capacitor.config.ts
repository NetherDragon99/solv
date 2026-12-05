import type { CapacitorConfig } from '@capacitor/cli';

const isBeta = process.env.VITE_APP_CHANNEL === 'beta';

const config: CapacitorConfig = {
  appId: isBeta ? 'com.solv.app.beta' : 'com.solv.app',
  appName: 'solv',
  webDir: 'dist-native',
  server: {
    androidScheme: 'https',
    // 'localhost' is an authorized Firebase domain by default so Auth & RTDB work cleanly.
    hostname: 'localhost',
  },
  android: {
    allowMixedContent: false,
    backgroundColor: '#000000',
  },
  plugins: {
    FirebaseAuthentication: {
      // Native plugin handles Android Google account picker & returns ID/access tokens;
      // JS Firebase SDK stays the single source of truth for auth & RTDB sessions.
      skipNativeAuth: true,
      providers: ['google.com'],
    },
    LocalNotifications: {
      smallIcon: 'ic_launcher_foreground',
      iconColor: '#10b981',
    },
  },
};

export default config;
