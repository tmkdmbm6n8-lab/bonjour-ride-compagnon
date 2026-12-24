import { mailHtml } from "./mail-html";

/** Tous les e-mails de StrasDrive partent de cette adresse. */
export const MAIL_FROM = "StrasDrive <notifications@strasdrive.fr>";

/** E-mails de service (Resend). Les secrets se règlent dans Lovable, jamais dans le code. Renvoie false si l’envoi n’est pas configuré. `view` : contenu mis en page (mail-html.js) ; `text` : même message en texte simple. */
export async function sendMail({ to, subject, text, key, view }) {
  if (!process.env.RESEND_API_KEY || !to?.length) return false;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST", signal: AbortSignal.timeout(8000),
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": key },
    body: JSON.stringify({ from: MAIL_FROM, to, subject, text, ...(view && { html: mailHtml(view) }) }),
  });
  if (!response.ok) console.error("E-mail refusé :", response.status);
  return response.ok;
}
