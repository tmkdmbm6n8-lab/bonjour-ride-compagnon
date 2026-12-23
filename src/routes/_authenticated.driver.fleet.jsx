import { createFileRoute } from "@tanstack/react-router";
import DriverLayout from "@/components/DriverLayout";
import { FleetAccount } from "@/components/FleetWorkspace";

export const Route = createFileRoute("/_authenticated/driver/fleet")({
  head: () => ({ meta: [{ title: "Flotte · StrasDrive" }, { name: "description", content: "Votre flotte StrasDrive : gérant, véhicules et documents." }] }),
  component: () => <DriverLayout><FleetAccount /></DriverLayout>,
});
