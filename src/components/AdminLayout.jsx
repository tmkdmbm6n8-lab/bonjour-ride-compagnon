"use client";

import {
  LayoutDashboard,
  Route,
  Car,
  Users,
  DollarSign,
  Inbox,
  MessagesSquare,
  Activity,
  Archive,
  Lightbulb,
  TriangleAlert,
  ShieldAlert,
  Repeat2,
  Scale,
  CarFront,
  UserCheck,
} from "lucide-react";

import { useEffect } from "react";
import { registerDriverPush } from "@/lib/native-push";
import { useRouter } from "@tanstack/react-router";
import AdminShell from "@/components/admin/AdminShell";
import { prefetchAdminScreens } from "@/lib/offline-prefetch";

// Grouped by job: one glance tells where to go (the flat list of 16 entries did not).
const GROUPS = [
  { title: "Pilotage", items: [
    { href: "/admin/dashboard", label: "Vue d’ensemble", short: "Accueil", icon: LayoutDashboard },
    { href: "/admin/monitoring", label: "Charge du site", icon: Activity },
  ] },
  { title: "Activité", items: [
    { href: "/admin/rides", label: "Courses", icon: Route },
    { href: "/admin/chained-rides", label: "Courses enchaînées", icon: Repeat2 },
    { href: "/admin/drivers", label: "Chauffeurs", icon: Car },
    { href: "/admin/vehicles", label: "Véhicules à valider", short: "Véhicules", icon: CarFront },
    { href: "/admin/identities", label: "Profils à valider", short: "Profils", icon: UserCheck },
    { href: "/admin/users", label: "Utilisateurs", icon: Users },
  ] },
  { title: "Argent", items: [
    { href: "/admin/pricing", label: "Tarification", icon: DollarSign },
    { href: "/admin/debts", label: "Impayés", icon: TriangleAlert },
  ] },
  { title: "Sécurité", items: [
    { href: "/admin/security", label: "Sécurité & Fraude", icon: ShieldAlert },
    { href: "/admin/fraud", label: "Suspicion de fraude", icon: TriangleAlert },
    { href: "/admin/chat-evidence", label: "Échanges signalés", icon: MessagesSquare },
    { href: "/admin/content-reports", label: "Modération", icon: MessagesSquare },
    { href: "/admin/regulations", label: "Réglementation VTC", short: "Règlements", icon: Scale },
  ] },
  { title: "Assistance", items: [
    { href: "/admin/support", label: "Assistance", icon: Inbox },
    { href: "/admin/driver-feedback?kind=idea", label: "Idées", icon: Lightbulb },
    { href: "/admin/driver-feedback?kind=report", label: "Signalements", icon: TriangleAlert },
    { href: "/admin/support?archive=1", label: "Archives", icon: Archive },
  ] },
];
const NAV = GROUPS.flatMap((group) => group.items);
const SHORTCUTS = ["/admin/dashboard", "/admin/rides", "/admin/drivers", "/admin/support"];

export default function AdminLayout({ children }) {
  const router = useRouter();
  useEffect(() => {
    // No push registration inside the apps: the administration is web only.
    if (!window.Capacitor?.isNativePlatform?.()) registerDriverPush({ audience: "admin" });
  }, []);
  // Admin tabs stay openable without network.
  useEffect(() => {
    const t = setTimeout(() => {
      void prefetchAdminScreens(
        router,
        NAV.map((n) => n.href.split("?")[0]),
      );
    }, 300);
    return () => clearTimeout(t);
  }, [router]);
  return (
    <>
      <AdminShell groups={GROUPS} shortcuts={SHORTCUTS}>
        {children}
      </AdminShell>
    </>
  );
}
