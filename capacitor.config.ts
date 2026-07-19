import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.example.app',
  appName: 'ai-chatbot',
  webDir: 'dist',
  server: {
    // The webview defaults to an https:// origin, which blocks calls to the
    // plain-http dev backend as mixed content.
    androidScheme: 'http',
    cleartext: true
  }
};

export default config;
