import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.glassnews.app.mobile',
  appName: 'GlassNews',
  webDir: 'dist-mobile',
  backgroundColor: '#F3F4F6',
  loggingBehavior: 'debug',
  android: {
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
    backgroundColor: '#F3F4F6',
  },
  plugins: {
    App: {
      disableBackButtonHandler: true,
    },
    StatusBar: {
      overlaysWebView: false,
      style: 'LIGHT',
      backgroundColor: '#F3F4F6',
    },
    CapacitorHttp: {
      enabled: false,
    },
  },
};

export default config;
