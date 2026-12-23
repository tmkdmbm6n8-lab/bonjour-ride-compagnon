export const DRIVER_FEEDBACK_TOPICS = {
  idea: "driver_feedback_idea",
  report: "driver_feedback_report",
};

const LABELS = { driver_feedback_idea: "Votre idée", driver_feedback_report: "Votre signalement" };
/** Objet affiché au chauffeur ; null si ce n’est ni une idée ni un signalement. */
export const driverFeedbackLabel = (topic) => LABELS[topic] || null;

export function driverFeedbackTopic(kind) {
  return typeof kind === "string" && Object.hasOwn(DRIVER_FEEDBACK_TOPICS, kind) ? DRIVER_FEEDBACK_TOPICS[kind] : null;
}
