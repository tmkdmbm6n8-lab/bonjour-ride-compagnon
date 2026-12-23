import { createFileRoute } from "@tanstack/react-router";
import DriverLayout from "@/components/DriverLayout";
import VehiclesPage from "@/components/driver/VehiclesPage";

export const Route = createFileRoute("/_authenticated/driver/vehicles")({
  head: () => ({ meta: [{ title: "Véhicules · StrasDrive" }, { name: "description", content: "Véhicules du chauffeur StrasDrive." }] }),
  component: () => <DriverLayout><VehiclesPage /></DriverLayout>,
});
