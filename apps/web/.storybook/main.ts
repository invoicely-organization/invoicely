import type { StorybookConfig } from '@storybook/react-vite';

// INV-212: the place where every shared component is seen alone. Storybook builds with the Vite config of the app
// (vite.config.ts: React, Tailwind, the alias "@"), so a story is drawn by the same theme as a screen. A story lives
// next to its component (`<name>.stories.tsx`); the app never imports one, so none reaches the build of the app (К7).
const config: StorybookConfig = {
  framework: '@storybook/react-vite',
  stories: ['../src/**/*.stories.tsx'],
  core: { disableTelemetry: true, disableWhatsNewNotifications: true },
};

export default config;
