import MenuCard from "@/components/shell/MenuCard";
import GoldAccount from "@/components/driver/GoldAccount";
import { DriverSafety, DriverSupport } from "@/components/driver/DriverHelp";
import useFleetBadge from "@/hooks/useFleetBadge";
import DriverProfileOverview from "@/components/driver/DriverProfileOverview";
import AccountModeSwitch from '@/components/shell/AccountModeSwitch';
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Car, CreditCard, Crown, FileCheck, HelpCircle, LogOut, ShieldCheck, SlidersHorizontal, Star, Users } from "lucide-react";
import DriverLayout from "@/components/DriverLayout";
import { useSearchParams } from "@/lib/archive-navigation";
import { signOut, useSession } from "@/lib/archive-auth";
import useDriverData from "@/hooks/useDriverData";
import { Avatar } from "@/components/ui/bits";

function DriverMenuPage() {
  const { data: session } = useSession();
  const { data } = useDriverData("/api/users/me?view=driver", 0);
  const { data: driverData } = useDriverData("/api/drivers/me", 0);
  const goldReturn = useSearchParams().get("gold");
  // Ancien retour de Stripe (?gold=…) : l'abonnement s'ouvre directement.
  const [panel, setPanel] = useState(goldReturn ? "gold" : null);
  // La ligne Flotte n'existe que pour un chauffeur invité ou déjà membre.
  const fleet = useFleetBadge(), fleetRole = fleet.role;
  const { data: papers } = useDriverData("/api/drivers/me/documents", 0);

  const user = data?.user || session?.user || {};
  const driver = driverData?.driver;

  const back = () => setPanel(null);
  if (panel === "gold") return <GoldAccount name={user.name || ""} onBack={back} />;
  if (panel === "support") return <DriverSupport onBack={back} />;
  if (panel === "safety") return <DriverSafety onBack={back} />;
  if (panel === "profile") return <DriverProfileOverview onBack={back} />;

  return (
    <div className="driver-tab-page drv-cockpit-page">
      {/* ── Carte Chauffeur Pro ── */}
      <button type="button" className="drv-hero-card driver-profile-open" onClick={() => setPanel("profile")} aria-label="Ouvrir mon profil chauffeur et mes distinctions">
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
        <MenuCard icon={Crown} title="StrasDrive Gold" text="Gérer mon abonnement" onClick={() => setPanel("gold")} />
        <MenuCard icon={CreditCard} title="Portefeuille & Virements" text="Solde et retraits automatiques" href="/driver/wallet" />
        <MenuCard icon={SlidersHorizontal} title="Préférences de course" text="Espèces, note minimum" href="/driver/preferences" />
        {["invited", "driver"].includes(fleetRole) && <MenuCard icon={Users} title="Flotte" text={fleetRole === "invited" ? `${fleet.name} vous invite` : "Véhicules, documents et gérant"} href="/driver/fleet" count={fleet.count} />}
        {fleetRole !== "driver" && <>
          <MenuCard icon={Car} title="Véhicules" text={driver?.vehicle?.model ? `${driver.vehicle.make || ""} ${driver.vehicle.model}`.trim() : "Votre voiture"} href="/driver/vehicles" />
          <MenuCard icon={FileCheck} title="Documents" text={papers?.page?.summary || "Vos papiers et leurs dates"} href="/driver/documents" />
        </>}
        <MenuCard icon={HelpCircle} title="Assistance StrasDrive" text="Questions fréquentes et messages" onClick={() => setPanel("support")} />
        <MenuCard icon={ShieldCheck} title="Sécurité & Charte" text="Urgences, conseils et règles VTC" onClick={() => setPanel("safety")} />
      </nav>

      {/* ── Déconnexion ── */}
      <div className="drv-logout-wrap">
        <button className="drv-logout-btn" onClick={() => signOut({ callbackUrl: "/" })}>
          <LogOut size={16} /> Se déconnecter
        </button>
      </div>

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
