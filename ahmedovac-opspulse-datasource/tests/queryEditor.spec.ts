import { test, expect } from '@grafana/plugin-e2e';

test('smoke: should render query editor controls', async ({ panelEditPage, readProvisionedDataSource }) => {
  const ds = await readProvisionedDataSource({ fileName: 'datasources.yaml' });
  await panelEditPage.datasource.set(ds.name);
  const row = panelEditPage.getQueryEditorRow('A');
  await expect(row.getByText('Query Mode', { exact: true })).toBeVisible();
  await expect(row.getByText('Metric', { exact: true })).toBeVisible();
  await expect(row.getByText('Service', { exact: true })).toBeVisible();
  await expect(row.getByText('Wire Format', { exact: true })).toBeVisible();
});

test('should execute JSON time-series query and render DataFrame table columns', async ({
  panelEditPage,
  readProvisionedDataSource,
}) => {
  const ds = await readProvisionedDataSource({ fileName: 'datasources.yaml' });
  await panelEditPage.datasource.set(ds.name);
  await panelEditPage.setVisualization('Table');
  await expect(panelEditPage.refreshPanel()).toBeOK();
  await expect(panelEditPage.panel.fieldNames).toContainText(['time']);
  await expect(panelEditPage.panel.data).not.toHaveCount(0);
});

test('should execute CSV time-series query and parse RFC 4180 CSV into DataFrame', async ({
  panelEditPage,
  readProvisionedDataSource,
  page,
}) => {
  const ds = await readProvisionedDataSource({ fileName: 'datasources.yaml' });
  await panelEditPage.datasource.set(ds.name);
  await panelEditPage.setVisualization('Table');

  const row = panelEditPage.getQueryEditorRow('A');
  const [csvResp] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/ds/query') && r.request().method() === 'POST'),
    row.getByRole('radio', { name: 'CSV' }).click({ force: true }),
  ]);
  expect(csvResp.ok()).toBe(true);
  await expect(row.getByRole('radio', { name: 'CSV' })).toBeChecked();
  await expect(panelEditPage.panel.fieldNames).toContainText(['time']);
  await expect(panelEditPage.panel.data).not.toHaveCount(0);
});

test('should execute service health JSON query and incidents CSV query', async ({
  panelEditPage,
  readProvisionedDataSource,
  page,
  selectors,
}) => {
  const ds = await readProvisionedDataSource({ fileName: 'datasources.yaml' });
  await panelEditPage.datasource.set(ds.name);
  await panelEditPage.setVisualization('Table');

  const row = panelEditPage.getQueryEditorRow('A');
  await row.getByRole('combobox', { name: 'Query Mode' }).click();
  const [svcResp] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/ds/query') && r.request().method() === 'POST'),
    panelEditPage.getByGrafanaSelector(selectors.components.Select.option).getByText('Service Health').click(),
  ]);
  expect(svcResp.ok()).toBe(true);
  await expect(panelEditPage.panel.data).toContainText(['api-gateway']);

  await row.getByRole('combobox', { name: 'Query Mode' }).click();
  await panelEditPage.getByGrafanaSelector(selectors.components.Select.option).getByText('Incidents Timeline').click();
  const [incResp] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/ds/query') && r.request().method() === 'POST'),
    row.getByRole('radio', { name: 'CSV' }).click({ force: true }),
  ]);
  expect(incResp.ok()).toBe(true);
  await expect(panelEditPage.panel.data).toContainText(['INC-']);
});

test('should report backend error cleanly for nonexistent custom REST endpoint', async ({
  panelEditPage,
  readProvisionedDataSource,
  selectors,
}) => {
  const ds = await readProvisionedDataSource({ fileName: 'datasources.yaml' });
  await panelEditPage.datasource.set(ds.name);

  const row = panelEditPage.getQueryEditorRow('A');
  await row.getByRole('combobox', { name: 'Query Mode' }).click();
  await panelEditPage.getByGrafanaSelector(selectors.components.Select.option).getByText('Custom Endpoint').click();
  await row.locator('#query-editor-custom-path').fill('/api/v1/nonexistent-endpoint');
  await row.locator('#query-editor-custom-path').blur();

  const res = await panelEditPage.refreshPanel();
  expect(res.status()).toBeGreaterThanOrEqual(400);
});
