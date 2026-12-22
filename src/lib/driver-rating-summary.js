import { accountRatingSummary } from './account-ratings.js';
export const DRIVER_RATING_UNLOCK_COUNT = 50;

/** No ride, passenger identity, contact details or precise date leaves this projection. */
export function driverRatingSummary(rows, priority = false) {
  const rated = rows.filter((row) => Number.isInteger(row.rating?.byRider) && row.rating.byRider >= 1 && row.rating.byRider <= 5);
  if (!priority && rated.length < DRIVER_RATING_UNLOCK_COUNT) {
    return { count: rated.length, threshold: DRIVER_RATING_UNLOCK_COUNT, locked: true, priority: false };
  }
  const distribution = [5, 4, 3, 2, 1].map((stars) => ({ stars, count: rated.filter((row) => row.rating.byRider === stars).length }));
  const comments = rated.filter((row) => (priority || row.rating.byRider >= 4) && typeof row.rating.riderComment === 'string' && row.rating.riderComment.trim()).map((row) => ({
    stars: row.rating.byRider,
    text: row.rating.riderComment.trim().slice(0,500)
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[e-mail masqué]')
      .replace(/(?:\+\d{1,3}[ .-]?)?(?:\d[ .-]?){9,14}\d/g, '[numéro masqué]'),
  }));
  return { locked: false, threshold: DRIVER_RATING_UNLOCK_COUNT, count: rated.length, average: accountRatingSummary(rows, 'driver').average, distribution, comments, priority };
}
