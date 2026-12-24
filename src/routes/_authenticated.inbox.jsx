import { createFileRoute } from "@tanstack/react-router";
import RiderLayout from "@/components/RiderLayout";
import HelpDesk from "@/components/rider/HelpDesk";
import "@/styles/rider-pages.css";

function InboxPage() {
  return <RiderLayout><div className="rp">
    <div className="rp-head"><h1>Inbox</h1></div>
    <HelpDesk />
  </div></RiderLayout>;
}

export const Route = createFileRoute("/_authenticated/inbox")({ head: () => ({ meta: [{ title: "Inbox · StrasDrive" }, { name: "description", content: "Vos échanges avec StrasDrive." }] }), component: InboxPage });
