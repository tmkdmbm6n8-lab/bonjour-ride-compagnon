import { createFileRoute } from "@tanstack/react-router";
import DriverLayout from "@/components/DriverLayout";
import PageHead from "@/components/driver/PageHead";
import ProfileCard from "@/components/profile/ProfileCard";

/** Nom, téléphone, photo, données et compte. */
function DriverProfilePage() {
  return <main className="rp drv-rp"><PageHead title="Mes informations" /><ProfileCard mode="driver" /></main>;
}

export const Route = createFileRoute('/_authenticated/driver/profile')({head:()=>({meta:[{title:"Profil chauffeur · StrasDrive"},{name:'description',content:"StrasDrive — profil chauffeur, service de mise en relation VTC et tarifs en euros."},{property:'og:title',content:"Profil chauffeur · StrasDrive"},{property:'og:description',content:"StrasDrive — profil chauffeur, service de mise en relation VTC et tarifs en euros."},{property:'og:type',content:'website'},{name:'twitter:card',content:'summary_large_image'}]}),component:() => <DriverLayout><DriverProfilePage/></DriverLayout>});
