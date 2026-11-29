export const DRIVER_FEEDBACK_TOPICS = {
  idea: "driver_feedback_idea",
  report: "driver_feedback_report",
};

export function driverFeedbackTopic(kind) {
  return typeof kind === "string" && Object.hasOwn(DRIVER_FEEDBACK_TOPICS, kind) ? DRIVER_FEEDBACK_TOPICS[kind] : null;
}
