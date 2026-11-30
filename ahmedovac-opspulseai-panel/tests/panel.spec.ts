import { test, expect } from '@grafana/plugin-e2e';

test('should load provisioned dashboard and render real OpsPulse DataFrames', async ({
  gotoDashboardPage,
  readProvisionedDashboard,
  page,
}) => {
  const dashboard = await readProvisionedDashboard({ fileName: 'dashboard.json' });
  const dashboardPage = await gotoDashboardPage({ uid: dashboard.uid });
  await dashboardPage.waitForPanelsQueriesToComplete();

  await expect(page.getByTestId('opspulse-panel-root')).toBeVisible();
  await expect(page.getByTestId('opspulse-overview')).toBeVisible();
  await expect(page.getByTestId('opspulse-kpi-grid')).toBeVisible();
  await expect(page.getByTestId('kpi-value-cpu_usage')).toContainText('%');
  await expect(page.getByTestId('kpi-value-memory_usage')).toContainText('%');
  await expect(page.getByTestId('kpi-value-api_latency')).toContainText('ms');
  await expect(page.getByTestId('kpi-value-error_rate')).toContainText('%');
  await expect(page.getByTestId('kpi-value-request_throughput')).toContainText('req/s');
  await expect(page.getByTestId('opspulse-chart').locator('svg')).toBeVisible();
  await expect(page.getByTestId('opspulse-services')).toContainText('api-gateway');
  await expect(page.getByTestId('opspulse-incidents')).toContainText('INC-');
  await expect(page.getByTestId('developer-attribution').first()).toContainText('Developed by Atahan Timuray & Ahmet Akif Öcal');
});

test('should respond to panel configuration options (section toggle, chart mode, CPU threshold)', async ({
  gotoPanelEditPage,
  readProvisionedDashboard,
  page,
}) => {
  const dashboard = await readProvisionedDashboard({ fileName: 'dashboard.json' });
  const panelEditPage = await gotoPanelEditPage({ dashboard, id: '1' });
  await expect(page.getByTestId('opspulse-panel-root')).toBeVisible();

  const options = panelEditPage.getCustomOptions('Opspulse-Ai');
  const showChartSwitch = options.getSwitch('Show time-series performance chart');
  await showChartSwitch.uncheck({ force: true });
  await expect(page.getByTestId('opspulse-chart')).not.toBeVisible();

  await showChartSwitch.check({ force: true });
  await expect(page.getByTestId('opspulse-chart')).toBeVisible();

  await options.getRadioGroup('Chart display mode').check('Bars');
  await expect(page.getByTestId('opspulse-chart').locator('svg')).toBeVisible();

  const cpuThresholdInput = options.getNumberInput('CPU warning threshold (%)');
  await cpuThresholdInput.fill('5');
  await cpuThresholdInput.blur();
  await expect(page.getByTestId('overview-status-badge')).toBeVisible();
});

test('should display loading state cleanly and handle empty and error panel states', async ({
  gotoPanelEditPage,
  readProvisionedDashboard,
  selectors,
  page,
}) => {
  const dashboard = await readProvisionedDashboard({ fileName: 'dashboard.json' });
  const panelEditPage = await gotoPanelEditPage({ dashboard, id: '1' });
  await expect(page.getByTestId('opspulse-panel-root')).toBeVisible();

  // 1. Verify empty-data state when /api/ds/query returns empty frames
  await page.route('**/api/ds/query*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ results: { A: { status: 200, frames: [] } } }),
    });
  });
  await expect(panelEditPage.refreshPanel()).toBeOK();
  await expect(panelEditPage.panel.locator).toContainText(/No data/i);

  // 2. Verify loading state while an in-flight /api/ds/query request is pending
  await page.unroute('**/api/ds/query*');
  let releaseQuery!: () => void;
  const queryGate = new Promise<void>((resolve) => {
    releaseQuery = resolve;
  });
  await page.route('**/api/ds/query*', async (route) => {
    await queryGate;
    await route.continue();
  });

  const refreshBtn = panelEditPage.getByGrafanaSelector(selectors.components.RefreshPicker.runButtonV2);
  await refreshBtn.click();
  await expect(page.getByTestId('opspulse-loading-state')).toBeVisible({ timeout: 5000 });
  releaseQuery();
  await expect(page.getByTestId('opspulse-panel-root')).toBeVisible({ timeout: 10000 });

  // 3. Verify panel error state when backend returns 400 query failure
  await page.unroute('**/api/ds/query*');
  await page.route('**/api/ds/query*', async (route) => {
    await route.fulfill({
      status: 400,
      contentType: 'application/json',
      body: JSON.stringify({ results: { A: { status: 400, error: 'Simulated OpsPulse API failure' } } }),
    });
  });
  const errRes = await panelEditPage.refreshPanel();
  expect(errRes.status()).toBe(400);
  await expect(panelEditPage.panel.getErrorIcon()).toBeVisible();
});

test('should surface diagnostic when OPENROUTER_API_KEY is missing and execute non-LLM local fallback demo', async ({
  gotoPanelEditPage,
  readProvisionedDashboard,
  page,
}) => {
  const dashboard = await readProvisionedDashboard({ fileName: 'dashboard.json' });
  await gotoPanelEditPage({ dashboard, id: '1' });

  await expect(page.getByTestId('opspulse-ai-section')).toBeVisible();
  const analyzeBtn = page.getByTestId('analyze-ai-button');
  await expect(analyzeBtn).toBeEnabled();
  await analyzeBtn.click();

  await expect(page.getByTestId('ai-error-banner')).toContainText(/OPENROUTER_API_KEY is not configured/i);

  const fallbackBtn = page.getByTestId('analyze-fallback-button');
  await expect(fallbackBtn).toBeVisible();
  await fallbackBtn.click();

  await expect(page.getByTestId('ai-fallback-banner')).toContainText(/NOT genuine LLM inference/i);
  await expect(page.getByTestId('ai-mode-badge')).toContainText('LOCAL FALLBACK (Non-LLM)');
  await expect(page.getByTestId('ai-analysis-results')).toContainText(/measured|cpu_usage/i);
});
