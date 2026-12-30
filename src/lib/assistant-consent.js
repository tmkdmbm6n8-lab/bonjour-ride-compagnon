// Avant le premier message à l'assistance : accord pour l'assistant automatique (Claude, d'Anthropic), une seule fois par compte.
const ASKS = /^\/api\/(users\/me\/support|drivers\/me\/inbox\/support|drivers\/me\/feedback|rides\/[0-9a-f-]{36}\/dispute)$/i;
export const asksAssistant = (method, path) => method === "POST" && ASKS.test(String(path).split("?")[0]);
export const ASSISTANT_TITLE = "Réponse par une intelligence artificielle";
export const ASSISTANT_TEXT = "Un assistant automatique peut vous répondre tout de suite. C’est Claude, une intelligence artificielle de la société Anthropic (États-Unis). Il reçoit votre message et un résumé de vos cinq dernières courses : date, état, prix, moyen de paiement et distance. Votre nom et votre e-mail ne lui sont pas envoyés.";
let known = null;
export const forgetAssistantChoice = () => { known = null; };

function question() {
  return new Promise((resolve) => {
    const box = document.createElement("dialog");
    box.setAttribute("aria-labelledby", "assistant-consent");
    box.style.cssText = "margin:auto;max-width:400px;width:calc(100% - 32px);padding:22px;border:1px solid #2f2f33;border-radius:22px;background:#141416;color:#fff;font:inherit";
    const add = (tag, text, css) => { const node = document.createElement(tag); node.textContent = text; node.style.cssText = css; box.append(node); return node; };
    add("h2", ASSISTANT_TITLE, "font-size:19px;margin:0 0 10px").id = "assistant-consent";
    add("p", ASSISTANT_TEXT, "font-size:14.5px;line-height:1.5;color:#c9ccd4;margin:0 0 18px");
    const button = (text, css, choice) => { const node = add("button", text, `display:block;width:100%;min-height:48px;border-radius:24px;font-weight:700;font-size:15px;margin-top:9px;cursor:pointer;${css}`); node.type = "button"; node.onclick = () => { box.close(); box.remove(); resolve(choice); }; };
    button("Accepter", "background:#fff;color:#000;border:0", "yes");
    button("Parler à une personne", "background:#1f1f23;color:#fff;border:1px solid #2f2f33", "no");
    box.addEventListener("cancel", (event) => event.preventDefault());
    document.body.append(box);
    box.showModal();
  });
}

/** `call(path, method, body)` parle au serveur. Une panne ici n'empêche jamais d'écrire : sans accord enregistré, un responsable répond. */
export async function ensureAssistantChoice(call) {
  if (known || typeof document === "undefined" || typeof HTMLDialogElement === "undefined") return;
  try {
    known = (await call("/api/users/me/assistant", "GET")).choice;
    if (!known) known = (await call("/api/users/me/assistant", "POST", { choice: await question() })).choice;
  } catch { known = null; }
}
