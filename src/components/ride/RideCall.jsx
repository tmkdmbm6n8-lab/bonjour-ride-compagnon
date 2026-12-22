import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { apiFetch } from "@/lib/archive-fetch";

async function callApi(rideId, body) {
  const response = await apiFetch(`/api/rides/${rideId}/call`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Appel impossible");
  return result;
}

/** Panneau d’appel : la page /call.html gère le son, ce composant fait les requêtes et détecte un appel entrant. */
export default function RideCall({ rideId, role, messages, name, outgoing, onEnd }) {
  const [incoming, setIncoming] = useState(null);
  const frame = useRef(null), seen = useRef(new Set());
  const last = messages[messages.length - 1];
  const callId = last?.type === "call" && last.from !== role ? last.id : "";
  useEffect(() => {
    if (!callId || seen.current.has(callId)) return;
    seen.current.add(callId);
    callApi(rideId, { action: "state", callId }).then((s) => { if (s.status === "ringing") setIncoming(callId); }).catch(() => {});
  }, [callId, rideId]);
  const active = outgoing ? "out" : incoming;
  useEffect(() => {
    if (!active) return;
    async function receive(event) {
      const message = event.data?.strasdriveCall, target = frame.current?.contentWindow;
      if (!message || event.origin !== window.location.origin || event.source !== target) return;
      if (message.type === "close") { setIncoming(null); onEnd(); return; }
      let reply;
      try { reply = [message.id, await callApi(rideId, message.body), null]; } catch (e) { reply = [message.id, null, e.message]; }
      target.postMessage({ callReply: reply }, window.location.origin);
    }
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [active, rideId, onEnd]);
  if (!active) return null;
  const query = new URLSearchParams({ role: outgoing ? "caller" : "callee", name, ...(outgoing ? {} : { call: incoming }) });
  return createPortal(
    <iframe ref={frame} key={active} title="Appel vocal" allow="microphone; autoplay" src={`/call.html?${query}`}
      style={{ position: "fixed", zIndex: 2147483000, top: "calc(env(safe-area-inset-top, 0px) + 10px)", left: "50%", transform: "translateX(-50%)", width: "min(420px, calc(100vw - 20px))", height: 84, border: 0, background: "transparent", colorScheme: "normal" }} />,
    document.body,
  );
}
