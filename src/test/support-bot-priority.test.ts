import { describe, expect, it } from "vitest";
import { asksPriority, humanHandles } from "../lib/support-bot";

const thread = (reason: string, last: object) => ({ escalated: { reason }, messages: [{ from: "admin", bot: true, text: "ok" }, last] });

describe("assistant : priorité et dossiers transmis", () => {
  it("reconnaît la question sur la priorité entre chauffeurs", () => {
    expect(asksPriority("Dans l’application, y a-t-il un système pour prioriser certains chauffeurs que d’autres")).toBe(true);
    expect(asksPriority("Des chauffeurs passent avant moi ?")).toBe(true);
    expect(asksPriority("Comment marche la priorité du Mode Destination pour un chauffeur ?")).toBe(false);
    expect(asksPriority("Mon document est refusé")).toBe(false);
  });
  it("continue de répondre après une transmission, sauf sujet réservé ou réponse d’un responsable", () => {
    const question = { from: "driver", text: "Autre question" };
    expect(humanHandles(thread("décision ou action humaine nécessaire", question))).toBe(false);
    expect(humanHandles(thread("sujet grave", question))).toBe(true);
    expect(humanHandles(thread("décision ou action humaine nécessaire", { from: "admin", text: "Je regarde" }))).toBe(true);
  });
});
