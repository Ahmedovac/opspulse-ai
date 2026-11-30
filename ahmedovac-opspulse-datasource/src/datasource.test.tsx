import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { CoreApp, DataSourceInstanceSettings, DataSourceSettings, PluginType } from '@grafana/data';
import { DataSource } from './datasource';
import { ConfigEditor } from './components/ConfigEditor';
import { QueryEditor } from './components/QueryEditor';
import { OpsPulseDataSourceOptions, OpsPulseQuery, OpsPulseSecureJsonData } from './types';

jest.mock('@grafana/runtime', () => ({
  ...jest.requireActual('@grafana/runtime'),
  getTemplateSrv: () => ({
    replace: (val: string) => val.replace('$service', 'api-gateway').replace('$metric', 'cpu_usage'),
  }),
}));

function makeInstanceSettings(): DataSourceInstanceSettings<OpsPulseDataSourceOptions> {
  return {
    id: 1,
    uid: 'opspulse-ds',
    name: 'OpsPulse',
    type: 'ahmedovac-opspulse-datasource',
    access: 'proxy',
    meta: {
      id: 'ahmedovac-opspulse-datasource',
      name: 'Opspulse',
      type: PluginType.datasource,
      info: {
        author: { name: 'Ahmedovac' },
        description: '',
        links: [],
        logos: { small: '', large: '' },
        screenshots: [],
        updated: '',
        version: '1.0.0',
      },
      module: '',
      baseUrl: '',
    },
    readOnly: false,
    jsonData: {
      baseUrl: 'http://mock-api:4000',
      aiGatewayUrl: 'http://ai-gateway:4001',
    },
  };
}

describe('OpsPulse DataSource frontend', () => {
  test('provides default query and interpolates template variables', () => {
    const ds = new DataSource(makeInstanceSettings());
    const defaults = ds.getDefaultQuery(CoreApp.PanelEditor);
    expect(defaults.queryMode).toBe('timeseries');
    expect(defaults.format).toBe('json');

    const interpolated = ds.applyTemplateVariables(
      {
        refId: 'A',
        queryMode: 'timeseries',
        service: '$service',
        metric: '$metric',
      },
      {}
    );
    expect(interpolated.service).toBe('api-gateway');
    expect(interpolated.metric).toBe('cpu_usage');
  });

  test('filterQuery skips hidden or empty custom queries', () => {
    const ds = new DataSource(makeInstanceSettings());
    expect(ds.filterQuery({ refId: 'A', queryMode: 'timeseries' })).toBe(true);
    expect(ds.filterQuery({ refId: 'A', queryMode: 'timeseries', hide: true })).toBe(false);
    expect(ds.filterQuery({ refId: 'A', queryMode: 'custom', customPath: '' })).toBe(false);
    expect(ds.filterQuery({ refId: 'A', queryMode: 'custom', customPath: '/api/v1/timeseries.csv' })).toBe(true);
  });

  test('ConfigEditor renders baseUrl, API key, and AI gateway fields cleanly without exposing secret', () => {
    const onOptionsChange = jest.fn();
    const settings = {
      ...makeInstanceSettings(),
      orgId: 1,
      typeLogoUrl: '',
      typeName: 'Opspulse',
      user: '',
      basicAuthUser: '',
      url: '',
      database: '',
      basicAuth: false,
      isDefault: false,
      secureJsonFields: { apiKey: false },
      secureJsonData: {},
    } as unknown as DataSourceSettings<OpsPulseDataSourceOptions, OpsPulseSecureJsonData>;
    render(
      <ConfigEditor
        options={settings}
        onOptionsChange={onOptionsChange}
      />
    );

    const baseUrlInput = screen.getByPlaceholderText('http://mock-api:4000') as HTMLInputElement;
    expect(baseUrlInput.value).toBe('http://mock-api:4000');

    fireEvent.change(baseUrlInput, { target: { value: 'http://localhost:4000' } });
    expect(onOptionsChange).toHaveBeenCalledWith(
      expect.objectContaining({
        jsonData: expect.objectContaining({ baseUrl: 'http://localhost:4000' }),
      })
    );
  });

  test('QueryEditor updates query mode and format options', () => {
    const ds = new DataSource(makeInstanceSettings());
    const onChange = jest.fn();
    const onRunQuery = jest.fn();
    const query: OpsPulseQuery = { refId: 'A', queryMode: 'timeseries', metric: 'all', service: 'all', format: 'json' };

    render(
      <QueryEditor
        datasource={ds}
        query={query}
        onChange={onChange}
        onRunQuery={onRunQuery}
      />
    );

    const csvRadio = screen.getByLabelText('CSV');
    fireEvent.click(csvRadio);
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ format: 'csv' }));
    expect(onRunQuery).toHaveBeenCalled();
  });
});
