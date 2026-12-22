import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Car, Clock, CreditCard, FileText, HelpCircle, Info, LogOut, ReceiptText, ShieldCheck, Star } from "lucide-react";
import RiderLayout from "@/components/RiderLayout";
import DriverReturnBar from "@/components/shell/DriverReturnBar";
import MenuCard from "@/components/shell/MenuCard";
import ProfileCard from "@/components/profile/ProfileCard";
import HelpDesk from "@/components/rider/HelpDesk";
import MyData from "@/components/rider/MyData";
import DebtSteps from "@/components/rider/DebtSteps";
import RiderPayments from "@/components/rider/RiderPayments";
import RiderCardsSection from "@/components/wallet/RiderCardsSection";
import Modal from "@/components/ui/Modal";
import { Avatar, money } from "@/components/ui/bits";
import { apiFetch } from "@/lib/archive-fetch";
import { signOut, useSession } from "@/lib/archive-auth";

const PANELS = {
  profile: ["Mon profil", () => <ProfileCard only />],
  cards: ["Portefeuille", () => <><RiderCardsSection /><RiderPayments /></>],
  debts: ["Solde à régulariser", ({ open }) => <DebtSteps onContest={(debt) => open("support", { topic: "Un paiement", about: `${debt.label}, ${new Date(debt.createdAt).toLocaleDateString("fr-FR")}`, text: "Ce montant me paraît faux : " })} />],
  support: ["Assistance", ({ start }) => <HelpDesk start={start} />],
  data: ["Mes données", ({ open }) => <MyData onPanel={open} />],
};

function RiderProfilePage() {
  const { data: session } = useSession();
  const [loaded, setLoaded] = useState(null);
  const [panel, setPanel] = useState(null);
  const [start, setStart] = useState(null);
  const [due, setDue] = useState(0);
  const open = (name, from = null) => { setStart(from); setPanel(name); };
  useEffect(() => {
    if (panel) return;
    apiFetch("/api/riders/me/debts").then((res) => res.json()).then((data) => setDue((data.debts || []).reduce((sum, debt) => sum + debt.dueCents, 0))).catch(() => {});
  }, [panel]);
  // Relu à chaque retour sur le menu : nom, photo et note à jour.
  useEffect(() => {
    if (panel) return undefined;
    let ignore = false;
    apiFetch("/api/users/me?view=rider")
      .then(async (res) => {
        if (!res.ok) return;
        const data = await res.json();
        if (!ignore) setLoaded(data.user);
      })
      .catch(() => {});
    return () => { ignore = true; };
  }, [panel]);
  const user = loaded || session?.user || {};
  const [title, Content] = PANELS[panel] || [];
  return (
    <div className="content-pad rider-menu-page">
      <button type="button" className="drv-hero-card driver-profile-open" onClick={() => setPanel("profile")} aria-label="Voir et modifier mon profil">
        <Avatar name={user.name || ""} src={user.avatar || ""} size="lg" />
        <div className="drv-hero-info">
          <h1>{user.name || "Mon compte"}</h1>
          <p className="drv-hero-vehicle">Voir et modifier mon profil</p>
        </div>
        <div className="drv-hero-rating">
          <Star size={14} fill="currentColor" />
          <span>{Number(user.rating?.average || 5).toFixed(2).replace(".", ",")}</span>
        </div>
      </button>
      <DriverReturnBar />
      <nav className="drv-menu-cards" aria-label="Menu client">
        {loaded && loaded.canDrive !== true && loaded.role !== "driver" && (
          <MenuCard icon={Car} title="Devenir chauffeur" text="Rejoindre StrasDrive" href="/become-driver" highlighted />
        )}
        <MenuCard icon={Clock} title="Mes courses" text="Historique et reçus" href="/rides" />
        <MenuCard icon={CreditCard} title="Portefeuille" text="Cartes et paiements" onClick={() => open("cards")} />
        {due > 0 && <MenuCard icon={ReceiptText} title="Solde à régulariser" text={<span style={{ color: "#ff5c5c", fontWeight: 600 }}>{money(due / 100)} à payer</span>} onClick={() => open("debts")} />}
        <MenuCard icon={HelpCircle} title="Assistance" text="Une question, un problème" onClick={() => open("support")} />
        <MenuCard icon={ShieldCheck} title="Mes données" text="Autorisations, téléchargement, suppression" onClick={() => open("data")} />
        <MenuCard icon={FileText} title="Conditions d’utilisation" text="Règles, prix et annulation" href="/terms" />
        <MenuCard icon={Info} title="Mentions légales" text="Informations sur StrasDrive" href="/mentions-legales" />
      </nav>
      <button type="button" className="rider-menu-logout" onClick={() => signOut({ callbackUrl: "/" })}>
        <LogOut size={16} aria-hidden="true" /> Se déconnecter
      </button>
      <Modal open={Boolean(panel)} onClose={() => setPanel(null)} title={title} maxWidth={560}>
        {Content ? <Content key={panel} open={open} start={start} /> : null}
      </Modal>
    </div>
  );
}

export const Route=createFileRoute('/_authenticated/profile')({head:()=>({meta:[{title:"Profil client · StrasDrive"},{name:'description',content:"StrasDrive — profil client, service de mise en relation VTC et tarifs en euros."},{property:'og:title',content:"Profil client · StrasDrive"},{property:'og:description',content:"StrasDrive — profil client, service de mise en relation VTC et tarifs en euros."},{property:'og:type',content:'website'},{name:'twitter:card',content:'summary_large_image'}]}),component:() => <RiderLayout><RiderProfilePage/></RiderLayout>});
