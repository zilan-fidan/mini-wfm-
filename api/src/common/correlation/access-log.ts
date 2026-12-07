import { Logger } from '@nestjs/common';
import { Request, Response } from 'express';

const STAFF_LOCATION_PATH = /^\/api\/(?:workforce-users\/[^/]+\/location|live\/locations|work-orders\/[^/]+\/nearby-staff)\/?$/i;

// (satır formatı )Interceptor ve middleware fallback'i aynı formatı kullanır; format tek yerde tutulur
export function writeAccessLog(
  logger: Logger,
  req: Request,
  res: Response,
  startedAt: number,
  correlationId: string,
) {
  const duration = Math.round(performance.now() - startedAt);
  const path = req.originalUrl.split('?', 1)[0];
  const url = STAFF_LOCATION_PATH.test(path)
    ? path.replace(/\/(?!\d+\/)[^/]+(?=\/(?:location|nearby-staff)\/?$)/i, '/:id')
    : req.originalUrl;
  const message = `${req.method} ${url} statusCode=${res.statusCode} duration=${duration}ms correlationId=${correlationId}`;

  if (res.statusCode >= 500) logger.error(message);
  else if (res.statusCode >= 400) logger.warn(message);
  else logger.log(message);
}
