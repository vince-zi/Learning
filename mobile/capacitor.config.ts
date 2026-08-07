import type { CapacitorConfig } from '@capacitor/cli'

const webUrl = process.env.LEARNINY_WEB_URL ?? 'https://www.vinceai.top'

const config: CapacitorConfig = {
  appId: 'top.vinceai.learniny',
  appName: 'Learniny',
  webDir: 'www',
  server: {
    url: webUrl,
    cleartext: false,
    allowNavigation: [
      'www.vinceai.top',
      'vinceai.top',
    ],
  },
}

export default config
