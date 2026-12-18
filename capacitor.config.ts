import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'io.github.arimanizeon.mimimimi2',
  appName: 'Mimimimimimimi! II',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: true,
    backgroundColor: '#0e1729',
    adjustMarginsForEdgeToEdge: 'disable',
  },
  plugins: {
    StatusBar: {
      overlaysWebView: true,
      style: 'DARK',
      backgroundColor: '#0e1729',
    },
    CapacitorUpdater: {
      autoUpdate: false,
      statsUrl: '',
      autoDeleteFailed: true,
      autoDeletePrevious: true,
      resetWhenUpdate: true,
      responseTimeout: 60,
    },
  },
};

export default config;
