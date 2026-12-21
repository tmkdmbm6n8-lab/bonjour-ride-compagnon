/** E-mails de service (Resend). Les secrets se règlent dans Lovable, jamais dans le code. Renvoie false si l’envoi n’est pas configuré. */
export async function sendMail({ to, subject, text, key }) {
  const from = process.env.SERVICE_MAIL_FROM || process.env.PAYOUT_NOTIFICATION_FROM;
  if (!process.env.RESEND_API_KEY || !from || !to?.length) return false;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST", signal: AbortSignal.timeout(8000),
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": key },
    body: JSON.stringify({ from, to, subject, text }),
  });
  if (!response.ok) console.error("E-mail refusé :", response.status);
  return response.ok;
}
