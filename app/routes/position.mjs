import { body } from '../http/request.mjs';
export function createPositionRoutes({ positionAnalysis }) {
  return async function handle({ req, res, route }) {
    if (route !== '/api/position' || req.method !== 'POST') return false;
    await positionAnalysis.respond(req, res, () => body(req));
    return true;
  };
}
