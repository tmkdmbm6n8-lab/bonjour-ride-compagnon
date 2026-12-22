import { useEffect, useRef, useState } from "react";

/** Formulaire de carte StrasDrive (public/pay.html), le même que dans les apps. */
export default function PayFrame({ form, button, onDone }) {
  const frame = useRef(null);
  const done = useRef(onDone);
  done.current = onDone;
  const [ready, setReady] = useState(false);
  const hash = new URLSearchParams({ type: form.type, k: form.publicKey, s: form.clientSecret, label: button, email: form.email || "" });
  useEffect(() => {
    let finished = false;
    const listen = (event) => {
      if (event.origin !== window.location.origin || event.source !== frame.current?.contentWindow) return;
      const message = event.data?.strasdrivePay;
      if (message?.type === "ready") setReady(true);
      if (message?.type === "done" && !finished) { finished = true; done.current(message.paymentMethod || ""); }
    };
    window.addEventListener("message", listen);
    return () => window.removeEventListener("message", listen);
  }, []);
  return <div style={{ position: "relative" }}>
    {!ready && <p role="status" className="small muted">Chargement du formulaire…</p>}
    <iframe ref={frame} title="Carte bancaire" src={`/pay.html#${hash}`} allow="payment"
      style={{ display: "block", width: "100%", height: 560, maxHeight: "62dvh", border: 0, background: "#000", borderRadius: 14 }} />
  </div>;
}
