// A passenger receives byDriver; a driver receives byRider. Never merge the roles.
// Même calcul que chez Uber : moyenne des 500 dernières notes. Chacun commence à 5,00 grâce à 5 notes de départ
// de 5 étoiles, les plus anciennes de la fenêtre : elles s'effacent quand 500 vraies notes sont là.
export const RATING_WINDOW = 500;
export const STARTING_RATINGS = 5;

/** Notes valables ; celles données pour une cause extérieure (bouchons, météo) ne comptent pas. */
export function countedScores(rows, mode = 'rider') {
  const [field, outside] = mode === 'driver' ? ['byRider', 'riderOutside'] : ['byDriver', 'driverOutside'];
  return rows.filter((row) => row.rating?.[outside] !== true).map((row) => row.rating?.[field])
    .filter((score) => Number.isInteger(score) && score >= 1 && score <= 5);
}
export function accountRatingSummary(rows, mode = 'rider') {
  const scores = countedScores(rows, mode);
  const seeds = Math.max(0, Math.min(STARTING_RATINGS, RATING_WINDOW - scores.length));
  return { average: (scores.reduce((a, b) => a + b, 0) + seeds * 5) / (scores.length + seeds), count: scores.length };
}
