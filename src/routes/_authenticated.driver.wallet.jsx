import { Suspense } from "react";
import { createFileRoute } from "@tanstack/react-router";
import DriverLayout from "@/components/DriverLayout";
import Payouts from "@/components/driver/PayoutCard";

export const Route=createFileRoute('/_authenticated/driver/wallet')({head:()=>({meta:[{title:"Virements · StrasDrive"},{name:'description',content:"StrasDrive — portefeuille chauffeur, service de mise en relation VTC et tarifs en euros."},{property:'og:title',content:"Virements · StrasDrive"},{property:'og:description',content:"StrasDrive — portefeuille chauffeur, service de mise en relation VTC et tarifs en euros."},{property:'og:type',content:'website'},{name:'twitter:card',content:'summary_large_image'}]}),component:() => <DriverLayout><Suspense fallback={null}><Payouts /></Suspense></DriverLayout>});
