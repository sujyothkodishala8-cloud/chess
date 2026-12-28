import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'io.github.sujyothkodishala8.chesslab',
  appName: 'Chess Lab',
  webDir: 'dist',
  // Matches the dark navy top bar / theme colour of the web app.
  backgroundColor: '#071830',
  android: {
    backgroundColor: '#071830',
  },
  plugins: {
    SplashScreen: {
      launchAutoHide: true,
      launchShowDuration: 700,
      backgroundColor: '#071830',
      showSpinner: false,
      androidScaleType: 'CENTER_CROP',
    },
  },
}

export default config
