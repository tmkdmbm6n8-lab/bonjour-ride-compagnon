// Accord pour l'assistant automatique (Claude, d'Anthropic) : sans lui, rien ne lui est envoyé et un responsable répond.
export async function assistantChoice(admin, uid) {
  const { data, error } = await admin.auth.admin.getUserById(uid);
  if (error) throw new Error("Réglage indisponible. Réessayez.");
  const choice = data.user?.user_metadata?.assistantConsent?.choice;
  return ["yes", "no"].includes(choice) ? choice : null;
}

export async function setAssistantChoice(admin, uid, choice) {
  if (!["yes", "no"].includes(choice)) throw new Error("Choix invalide");
  const { error } = await admin.auth.admin.updateUserById(uid, { user_metadata: { assistantConsent: { choice, at: new Date().toISOString() } } });
  if (error) throw new Error("Votre choix n’a pas pu être enregistré. Réessayez.");
  return { choice };
}
