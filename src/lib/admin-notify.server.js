import { pushUsers } from "./vtc-push.server";
import { sendMail } from "./mail.server";

/** Prévient tous les administrateurs : notification et e-mail ensemble. Un envoi raté n’annule jamais l’action. */
export async function notifyAdmins(admin, { type, path, title, body, text, key, view }) {
  const roles = await admin.from("user_roles").select("user_id").eq("role", "admin");
  if (roles.error) throw new Error("Administrateurs introuvables");
  const ids = [...new Set(roles.data.map((r) => r.user_id))];
  const push = pushUsers(admin, ids, { notification: { title, body }, data: { type, path } })
    .catch((e) => console.error("Administration, notification :", e?.message || e));
  const mail = (async () => {
    const users = await Promise.all(ids.map((id) => admin.auth.admin.getUserById(id)));
    const to = [...new Set(users.map((u) => u.data?.user?.email).filter(Boolean))];
    await sendMail({ to, subject: `StrasDrive — ${title}`, text: `${text}\n\nDétail : https://strasdrive.fr${path}`, key,
      view: { title, intro: view ? undefined : text, button: { label: "Ouvrir l’administration", url: path }, ...view } });
  })().catch((e) => console.error("Administration, e-mail :", e?.message || e));
  await Promise.all([push, mail]);
}
