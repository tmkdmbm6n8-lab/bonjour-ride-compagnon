import { describe, expect, it } from "vitest";
import { favoriteUntil, heldForFavorite } from "@/lib/scheduled-rides";

const now = Date.parse("2027-01-04T10:00:00Z");
const hours = (n: number) => new Date(now + n * 3600000);

describe("trajet récurrent avec le chauffeur favori", () => {
  it("lui laisse 24 heures, moins si la course est proche", () => {
    expect(favoriteUntil(hours(120), now)).toBe(hours(24).toISOString());
    expect(favoriteUntil(hours(8), now)).toBe(hours(4).toISOString());
  });
  it("la cache aux autres jusqu'à son refus ou la fin du délai", () => {
    const plan = { favoriteDriverId: "fav", favoriteUntil: hours(4).toISOString() };
    expect(heldForFavorite(plan, "autre", now)).toBe(true);
    expect(heldForFavorite(plan, "fav", now)).toBe(false);
    expect(heldForFavorite({ ...plan, favoriteOpen: true }, "autre", now)).toBe(false);
    expect(heldForFavorite(plan, "autre", now + 5 * 3600000)).toBe(false);
    expect(heldForFavorite({}, "autre", now)).toBe(false);
  });
});
