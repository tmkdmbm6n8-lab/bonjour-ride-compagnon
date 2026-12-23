import { createFileRoute } from "@tanstack/react-router";
import DriverLayout from "@/components/DriverLayout";
import DocumentsPage from "@/components/driver/DocumentsCard";

export const Route = createFileRoute("/_authenticated/driver/documents")({
  head: () => ({ meta: [{ title: "Documents · StrasDrive" }, { name: "description", content: "Documents du chauffeur StrasDrive." }] }),
  component: () => <DriverLayout><DocumentsPage /></DriverLayout>,
});
