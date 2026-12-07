import { AdvancedConsoleLogger, type QueryRunner } from 'typeorm';

export const STAFF_LOCATION_QUERY = '/* staff-location */';

export class LocationQueryLogger extends AdvancedConsoleLogger {
  logQuery(query: string, parameters?: unknown[], runner?: QueryRunner): void {
    super.logQuery(query, query.startsWith(STAFF_LOCATION_QUERY) ? undefined : parameters, runner);
  }

  logQuerySlow(time: number, query: string, parameters?: unknown[], runner?: QueryRunner): void {
    super.logQuerySlow(time, query, query.startsWith(STAFF_LOCATION_QUERY) ? undefined : parameters, runner);
  }

  logQueryError(error: string, query: string, parameters?: unknown[], runner?: QueryRunner): void {
    if (query.startsWith(STAFF_LOCATION_QUERY)) {
      super.logQueryError('Personel konum sorgusu başarısız', query, undefined, runner);
      return;
    }

    super.logQueryError(error, query, parameters, runner);
  }
}
