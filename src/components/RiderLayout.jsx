"use client";

import { Navigation, Heart, CalendarClock, Repeat2, MessagesSquare, Menu } from "lucide-react";

import { useEffect } from "react";
import { useRouter } from "@tanstack/react-router";
import AppShell from "@/components/shell/AppShell";
import useRiderInbox from "@/hooks/useRiderInbox";
import { prefetchRiderAssets } from "@/lib/offline-prefetch";
import "@/styles/rider-mobile.css";

const NAV = [
  { href: "/dashboard", label: "Voyager", icon: Navigation },
  { href: "/favorite", label: "Favori", icon: Heart },
  { href: "/transport", label: "Réservation", icon: CalendarClock },
  { href: "/recurring", label: "Récurrents", icon: Repeat2 },
  { href: "/inbox", label: "Inbox", icon: MessagesSquare },
  { href: "/profile", label: "Menu", icon: Menu },
];

export default function RiderLayout({ children }) {
  const router = useRouter();
  // Loads every rider tab and its data in the background so the app keeps working without network.
  useEffect(() => {
    const timer = setTimeout(() => { void prefetchRiderAssets(router); }, 300);
    return () => clearTimeout(timer);
  }, [router]);
  const { unread } = useRiderInbox(60000);
  return (
    <AppShell nav={NAV.map((item) => (item.href === "/inbox" ? { ...item, badge: unread } : item))} variant="rider">
      {children}
    </AppShell>
  );
}
