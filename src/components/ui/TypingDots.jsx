import "@/styles/typing-dots.css";

/** Bulle « en train d’écrire » : trois points qui montent l’un après l’autre. */
export default function TypingDots() {
  return <span className="typing-dots" role="status" aria-label="L’assistant automatique écrit"><i /><i /><i /></span>;
}

/** Un responsable suit déjà cette demande : l’assistant automatique n’écrira pas. */
export function humanFollows(thread) {
  const last = thread?.messages?.filter((message) => message.from === "admin").at(-1);
  return Boolean(last && !last.bot && thread.status !== "resolved");
}
