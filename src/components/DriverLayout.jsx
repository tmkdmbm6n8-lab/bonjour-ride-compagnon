"use client";

import {
  Gauge,
  CalendarDays,
  Route as RouteIcon,
  Wallet,
  MessagesSquare,
  Menu,
  QrCode,
  Gem,
  ShieldAlert,
  LogOut,
} from "lucide-react";
import { useEffect, createContext, useContext, useState } from "react";
import Link from "@/lib/archive-navigation";
import useFleetBadge from "@/hooks/useFleetBadge";
import useDriverData from "@/hooks/useDriverData";
import AppShell from "@/components/shell/AppShell";
import { registerDriverPush } from "@/lib/native-push";
import { apiFetch as fetch } from "@/lib/archive-fetch";
import { signOut, useSession } from "@/lib/archive-auth";
import { prefetchDriverAssets } from "@/lib/offline-prefetch";
import { useRouter as useTanstackRouter } from "@tanstack/react-router";

const NAV = [
  { href: "/driver/dashboard", label: "Accueil", icon: Gauge },
  { href: "/driver/reservations", label: "Réservations", compactLabel: "Réserv", icon: CalendarDays },
  { href: "/driver/private-clients", label: "Clients", icon: QrCode },
  { href: "/driver/discover", label: "Trafic", icon: RouteIcon },
  { href: "/driver/earnings", label: "Revenus", icon: Wallet },
  { href: "/driver/inbox", label: "Inbox", icon: MessagesSquare },
  { href: "/driver/menu", label: "Menu", icon: Menu },
];

const GoldContext = createContext(null);
export const useDriverGold = () => useContext(GoldContext);
const GoldLoadContext = createContext({ loading: true, error: "", reload: () => {} });
export const useDriverGoldLoad = () => useContext(GoldLoadContext);
const STANDARD_NAV = [NAV[0], NAV[1], { href: "/driver/discover", label: "Découvrir", icon: RouteIcon }, ...NAV.slice(4, 6), { href: "/driver/private-clients", label: "SDGold", icon: Gem }, NAV[6]];

/** Compte fermé : ce que le chauffeur a gagné lui est toujours versé. */
function FinalPayout() {
  const { data, error } = useDriverData("/api/drivers/me/payouts", 60000);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  if (!data) return <p className="driver-banned-message" role="status">{error ? "Votre solde ne se charge pas. Il reste à vous : contactez l’assistance." : "Chargement de votre solde…"}</p>;
  const balance = Number(data.balance) || 0;
  async function addBank() {
    setBusy(true); setProblem("");
    try {
      const res = await fetch("/api/drivers/me/payouts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "onboard" }) });
      const result = await res.json();
      if (!res.ok || !result.url) throw new Error(result.error || "Impossible d’ouvrir l’ajout du compte bancaire.");
      window.location.assign(result.url);
    } catch (e) { setProblem(e.message); setBusy(false); }
  }
  return (
    <div style={{ margin: "0 0 18px", padding: 16, borderRadius: 18, border: "1px solid #2f2f33", background: "#1a1a1d", color: "#fff", textAlign: "left" }}>
      <small style={{ color: "#a4a9b4" }}>Il vous reste à recevoir</small>
      <p style={{ margin: "2px 0 6px", fontSize: 30, fontWeight: 700 }}>{balance.toFixed(2).replace(".", ",")} €</p>
      {balance > 0 ? (data.payoutsEnabled === false || data.connected === false
        ? <><p style={{ margin: "0 0 10px", color: "#a4a9b4", fontSize: 14 }}>Ajoutez votre compte bancaire pour recevoir ce virement.</p><button type="button" className="btn btn-primary btn-full" disabled={busy} onClick={addBank}>{busy ? "Ouverture…" : "Ajouter mon compte bancaire"}</button></>
        : <p style={{ margin: 0, color: "#a4a9b4", fontSize: 14 }}>Virement automatique le {new Date(data.nextPayoutAt).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}. La suspension ne le bloque pas.</p>)
        : <p style={{ margin: 0, color: "#a4a9b4", fontSize: 14 }}>Tout a été versé.</p>}
      {problem && <p role="alert" style={{ margin: "10px 0 0", color: "#ff8a8a", fontSize: 14 }}>{problem}</p>}
    </div>
  );
}

export default function DriverLayout({ children }) {
  const router = useTanstackRouter();
  const { data: goldData, error: goldError, reload: reloadGold } = useDriverData("/api/drivers/me/gold", 15000);
  const { live } = useSession();
  const gold = goldData?.gold;
  const isSuspended = live?.suspended && !live?.hasDriverRide;
  const { data: reservationData } = useDriverData("/api/drivers/me/accepted-reservations", 5000);
  const fleet = useFleetBadge();
  const reservationBadge = (reservationData?.reservations || []).filter(item => item.status === "modified_pending").length + (reservationData?.canceled || []).length;
  const navWithBadges = (gold?.active ? NAV : STANDARD_NAV).map(item =>
    item.href === "/driver/reservations" ? {...item,badge:reservationBadge} : item.href === "/driver/menu" ? {...item,badge:fleet.count} : item
  );

  useEffect(() => { registerDriverPush(); }, []);

  // Keep online time observed while using any driver tab, including when stationary.
  useEffect(() => {
    let stopped = false;
    let pending = false;
    const heartbeat = async () => {
      if (stopped || pending) return;
      pending = true;
      try {
        await fetch("/api/drivers/me/online-time", { method: "POST" });
      } catch {
        /* A network gap is not counted as confirmed connection time. */
      } finally {
        pending = false;
      }
    };
    heartbeat();
    const timer = setInterval(heartbeat, 30000);
    window.addEventListener("focus", heartbeat);
    return () => {
      stopped = true;
      clearInterval(timer);
      window.removeEventListener("focus", heartbeat);
    };
  }, []);

  // Préchargement automatique de tous les onglets en arrière-plan
  useEffect(() => {
    const timer = setTimeout(() => {
      void prefetchDriverAssets(router);
    }, 300);
    return () => clearTimeout(timer);
  }, [router]);

  // Écran de bannissement total : bloque l'accès à toute l'application
  if (isSuspended) {
    return (
      <div className="driver-banned-lockout-screen">
        <div className="driver-banned-card">
          <div className="driver-banned-icon-wrap">
            <ShieldAlert size={56} className="driver-banned-icon" />
          </div>
          <h1>Compte suspendu</h1>
          <p className="driver-banned-message">
            Votre accès chauffeur a été suspendu. Si vous pensez qu’il s’agit d’une erreur, contactez
            l’assistance.
          </p>
          <FinalPayout />
          <div className="driver-banned-actions">
            <Link href="/contact?topic=driver_support" className="btn btn-primary btn-full">
              Contacter l’assistance
            </Link>
            <button type="button" className="btn btn-secondary btn-full" onClick={() => signOut({ callbackUrl: "/" })}>
              <LogOut size={17} style={{ marginRight: 8 }} />
              Se déconnecter
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <GoldContext.Provider value={gold}>
      <GoldLoadContext.Provider value={{ loading: !goldData && !goldError, error: goldError || (goldData && !gold ? "Votre abonnement n’a pas pu être chargé." : ""), reload: reloadGold }}>
      <AppShell nav={navWithBadges} variant="driver">
        {children}
      </AppShell>
      </GoldLoadContext.Provider>
    </GoldContext.Provider>
  );
}
