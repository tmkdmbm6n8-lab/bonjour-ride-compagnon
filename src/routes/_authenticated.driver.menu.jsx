
import GoldAccount from "@/components/driver/GoldAccount";
import { DriverSafety, DriverSupport } from "@/components/driver/DriverHelp";
import { supabase } from "@/integrations/supabase/client";
import DriverProfileOverview from "@/components/driver/DriverProfileOverview";
import AccountModeSwitch from '@/components/shell/AccountModeSwitch';
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Car, ChevronRight, CreditCard, Crown, FileText, HelpCircle, LogOut, Mail, ShieldCheck, SlidersHorizontal, Star, Users } from "lucide-react";
import DriverLayout from "@/components/DriverLayout";
import Link, { useSearchParams } from "@/lib/archive-navigation";
import { signOut, useSession } from "@/lib/archive-auth";
import useDriverData from "@/hooks/useDriverData";
import { Avatar } from "@/components/ui/bits";
import Modal from "@/components/ui/Modal";
import Waybill from "@/components/driver/Waybill";

function MenuCard({ icon: Icon, title, text, href, onClick, highlighted }) {
  const body = <><span className="drv-menu-icon"><Icon size={20} aria-hidden="true" /></span><span><strong>{title}</strong><small>{text}</small></span><ChevronRight size={18} aria-hidden="true" /></>;
  const className = `drv-menu-card${highlighted ? " highlighted" : ""}`;
  return href ? <Link href={href} className={className}>{body}</Link> : <button type="button" className={className} onClick={onClick}>{body}</button>;
}

function DriverMenuPage() {
  const { data: session } = useSession();
  const { data } = useDriverData("/api/users/me?view=driver", 0);
  const { data: driverData } = useDriverData("/api/drivers/me", 0);
  const goldReturn = useSearchParams().get("gold");
  // Ancien retour de Stripe (?gold=…) : l'abonnement s'ouvre directement.
  const [panel, setPanel] = useState(goldReturn ? "gold" : null);
  const [fleetRole, setFleetRole] = useState("");
  // Le bouton flotte n'existe que pour un chauffeur invité ou déjà membre.
  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const { data: view, error } = await supabase.rpc("sd_fleet", { action: "view", payload: {} });
        if (live && !error) setFleetRole(view?.role || "");
      } catch { /* Hors réseau : le dernier état connu reste affiché. */ }
    };
    void load();
    const timer = setInterval(load, 20000);
    return () => { live = false; clearInterval(timer); };
  }, []);
  const [waybill, setWaybill] = useState(false);
  const [overviewOpen, setOverviewOpen] = useState(false);

  const user = data?.user || session?.user || {};
  const driver = driverData?.driver;

  return (
    <div className="driver-tab-page drv-cockpit-page">
      {/* ── Carte Chauffeur Pro ── */}
      <button type="button" className="drv-hero-card driver-profile-open" onClick={() => setOverviewOpen(true)} aria-label="Ouvrir mon profil chauffeur et mes distinctions">
        <Avatar name={user.name || ""} src={user.avatar || ""} size="lg" />
        <div className="drv-hero-info">
          <h1>{user.name || "Chauffeur StrasDrive"}</h1>
          <p className="drv-hero-vehicle">
            {driver?.vehicle
              ? `${driver.vehicle.make} ${driver.vehicle.model} · ${driver.vehicle.plate}`
              : "Véhicule en cours"}
          </p>
        </div>
        <div className="drv-hero-rating">
          <Star size={14} fill="currentColor" />
          <span>{Number(user.rating?.average || 5).toFixed(2).replace(".", ",")}</span>
        </div>
      </button>

      <AccountModeSwitch mode="rider"/>

      {/* Une option par ligne, comme dans les apps. */}
      <nav className="drv-menu-cards" aria-label="Menu chauffeur">
        {fleetRole === "invited" && <MenuCard icon={Mail} title="Vous avez reçu une invitation de flotte" text="Appuyez pour rejoindre ou refuser" href="/contact?topic=fleet" highlighted />}
        <MenuCard icon={Crown} title="StrasDrive Gold" text="Gérer mon abonnement" onClick={() => setPanel("gold")} />
        <MenuCard icon={CreditCard} title="Portefeuille & Virements" text="Solde et retraits automatiques" href="/driver/wallet" />
        <MenuCard icon={SlidersHorizontal} title="Préférences de course" text="Espèces, note min, GPS" href="/driver/preferences" />
        <MenuCard icon={Car} title="Véhicule & Documents" text="Agrément et assurance" href="/driver/profile" />
        {fleetRole === "driver" && <MenuCard icon={Users} title="Gérer la flotte" text="Véhicules, documents et gérant" href="/contact?topic=fleet" />}
        <MenuCard icon={FileText} title="Feuille de route VTC" text="Registre officiel de la journée" onClick={() => setWaybill(true)} />
        <MenuCard icon={HelpCircle} title="Assistance StrasDrive" text="Questions fréquentes et messages" onClick={() => setPanel("support")} />
        <MenuCard icon={ShieldCheck} title="Sécurité & Charte" text="Urgences, conseils et règles VTC" onClick={() => setPanel("safety")} />
      </nav>

      {/* ── Déconnexion ── */}
      <div className="drv-logout-wrap">
        <button className="drv-logout-btn" onClick={() => signOut({ callbackUrl: "/" })}>
          <LogOut size={16} /> Se déconnecter
        </button>
      </div>

      <DriverProfileOverview open={overviewOpen} onClose={() => setOverviewOpen(false)} />
      <Modal open={panel !== null} onClose={() => setPanel(null)} title={{ gold: "StrasDrive Gold", support: "Assistance", safety: "Sécurité & Charte" }[panel]} portal sheetOnMobile={false} maxWidth={620}>
        {panel === "gold" && <GoldAccount />}
        {panel === "support" && <DriverSupport />}
        {panel === "safety" && <DriverSafety onReport={() => setPanel("support")} />}
      </Modal>
      <Waybill open={waybill} onClose={() => setWaybill(false)} />
    </div>
  );
}

export const Route = createFileRoute("/_authenticated/driver/menu")({
  head: () => ({ meta: [{"title": "Menu chauffeur · StrasDrive"}, {"name": "description", "content": "Votre profil, documents, préférences et assistance chauffeur StrasDrive."}, {"property": "og:title", "content": "Menu chauffeur · StrasDrive"}, {"property": "og:description", "content": "Votre profil, documents, préférences et assistance chauffeur StrasDrive."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary"}] }),
  component: () => (
    <DriverLayout>
      <DriverMenuPage />
    </DriverLayout>
  ),
});
