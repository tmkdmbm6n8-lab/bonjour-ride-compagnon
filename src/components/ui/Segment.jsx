/** Choix entre deux à quatre options : la pastille glisse jusqu’à celle touchée. */
export default function Segment({ options, value, onChange, soft = false }) {
  const at = Math.max(0, options.findIndex(([key]) => key === value));
  return <div className={`rp-seg slide${soft ? " soft" : ""}`} style={{ "--n": options.length, "--at": at }}>
    {options.map(([key, label, Icon]) => <button key={key} type="button" aria-pressed={key === value} onClick={() => onChange(key)}>{Icon && <Icon size={17} />}{label}</button>)}
  </div>;
}
