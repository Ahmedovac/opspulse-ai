import { CoreApp, DataSourceInstanceSettings, ScopedVars } from '@grafana/data';
import { DataSourceWithBackend, getTemplateSrv } from '@grafana/runtime';

import { DEFAULT_QUERY, OpsPulseDataSourceOptions, OpsPulseQuery } from './types';

export class DataSource extends DataSourceWithBackend<OpsPulseQuery, OpsPulseDataSourceOptions> {
  constructor(instanceSettings: DataSourceInstanceSettings<OpsPulseDataSourceOptions>) {
    super(instanceSettings);
  }

  getDefaultQuery(_: CoreApp): Partial<OpsPulseQuery> {
    return DEFAULT_QUERY;
  }

  applyTemplateVariables(query: OpsPulseQuery, scopedVars: ScopedVars): OpsPulseQuery {
    const templateSrv = getTemplateSrv();
    return {
      ...query,
      service: query.service ? templateSrv.replace(query.service, scopedVars) : 'all',
      metric: query.metric ? templateSrv.replace(query.metric, scopedVars) : 'all',
      customPath: query.customPath ? templateSrv.replace(query.customPath, scopedVars) : undefined,
      queryText: query.queryText ? templateSrv.replace(query.queryText, scopedVars) : undefined,
    };
  }

  filterQuery(query: OpsPulseQuery): boolean {
    if (query.hide) {
      return false;
    }
    if (query.queryMode === 'custom') {
      return Boolean(query.customPath && query.customPath.trim().length > 0);
    }
    return true;
  }
}
