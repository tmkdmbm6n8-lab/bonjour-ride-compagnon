import WriteTeam from "@/components/driver/WriteTeam";

/** « Vos idées » et « Signaler un problème » : la conversation s’ouvre directement. */
export default function DriverFeedback({ kind, onClose }) {
  const idea = kind === "idea";
  return <WriteTeam subject={kind} feedback={kind} title={idea ? "Vos idées" : "Signaler un problème"} placeholder={idea ? "Dites-nous ce qui rendrait StrasDrive meilleur." : "Expliquez ce qui ne va pas, en quelques mots."} onClose={onClose} />;
}
