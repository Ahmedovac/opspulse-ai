import path from 'node:path';
import type { PluginOptions } from '@grafana/plugin-e2e';
import { defineConfig } from '@playwright/test';
import baseConfig from './.config/playwright.config';

/**
 * Extend Grafana's scaffolded Playwright config to connect to the live
 * Docker Compose Grafana instance and shared provisioning directory.
 */
const grafanaCredentials = {
  user: process.env.GRAFANA_ADMIN_USER || 'admin',
  password: process.env.GRAFANA_ADMIN_PASSWORD || 'opspulse-local-admin',
};

export default defineConfig<PluginOptions>(baseConfig, {
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    user: grafanaCredentials,
    grafanaAPICredentials: grafanaCredentials,
    provisioningRootDir: path.resolve(__dirname, '../infrastructure/grafana/provisioning'),
  },
});
