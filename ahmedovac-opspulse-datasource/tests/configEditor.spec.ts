import { test, expect } from '@grafana/plugin-e2e';
import { OpsPulseDataSourceOptions, OpsPulseSecureJsonData } from '../src/types';

test('smoke: should render all OpsPulse config fields', async ({
  createDataSourceConfigPage,
  readProvisionedDataSource,
  page,
}) => {
  const ds = await readProvisionedDataSource({ fileName: 'datasources.yaml' });
  await createDataSourceConfigPage({ type: ds.type });
  await expect(page.locator('#config-editor-base-url')).toBeVisible();
  await expect(page.locator('#config-editor-api-key')).toBeVisible();
  await expect(page.locator('#config-editor-timeout')).toBeVisible();
  await expect(page.locator('#config-editor-ai-gateway-url')).toBeVisible();
});

test('"Save & test" succeeds with valid Docker API base URL and API key', async ({
  createDataSourceConfigPage,
  readProvisionedDataSource,
  page,
}) => {
  const ds = await readProvisionedDataSource<OpsPulseDataSourceOptions, OpsPulseSecureJsonData>({
    fileName: 'datasources.yaml',
  });
  const configPage = await createDataSourceConfigPage({ type: ds.type });
  await page.locator('#config-editor-base-url').fill(ds.jsonData.baseUrl ?? 'http://mock-api:4000');
  await page
    .locator('#config-editor-api-key')
    .fill(ds.secureJsonData?.apiKey || process.env.OPSPULSE_API_KEY || 'local-development-placeholder');
  await page.locator('#config-editor-ai-gateway-url').fill(ds.jsonData.aiGatewayUrl ?? 'http://ai-gateway:4001');
  await expect(configPage.saveAndTest()).toBeOK();
});

test('"Save & test" fails cleanly when API key is missing', async ({
  createDataSourceConfigPage,
  readProvisionedDataSource,
  page,
}) => {
  const ds = await readProvisionedDataSource<OpsPulseDataSourceOptions, OpsPulseSecureJsonData>({
    fileName: 'datasources.yaml',
  });
  const configPage = await createDataSourceConfigPage({ type: ds.type });
  await page.locator('#config-editor-base-url').fill(ds.jsonData.baseUrl ?? 'http://mock-api:4000');
  await expect(configPage.saveAndTest()).not.toBeOK();
  await expect(configPage).toHaveAlert('error', { hasText: /API key is missing/i });
});

test('"Save & test" returns clear error when API key is invalid', async ({
  createDataSourceConfigPage,
  readProvisionedDataSource,
  page,
}) => {
  const ds = await readProvisionedDataSource<OpsPulseDataSourceOptions, OpsPulseSecureJsonData>({
    fileName: 'datasources.yaml',
  });
  const configPage = await createDataSourceConfigPage({ type: ds.type });
  await page.locator('#config-editor-base-url').fill(ds.jsonData.baseUrl ?? 'http://mock-api:4000');
  await page.locator('#config-editor-api-key').fill('invalid-test-key');
  await expect(configPage.saveAndTest()).not.toBeOK();
  await expect(configPage).toHaveAlert('error', { hasText: /401|Unauthorized|authentication failed/i });
});
