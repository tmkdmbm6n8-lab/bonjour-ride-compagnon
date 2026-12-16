import { createFileRoute } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import AdminLayout from '@/components/AdminLayout';
import { apiFetch } from '@/lib/archive-fetch';
import { Loading, VEHICLE_LABELS, money } from '@/components/ui/bits';
import { useToast } from '@/components/ui/Toast';
import { Euro, Car, Crown, PawPrint, Users } from 'lucide-react';
import AdminPage, { eur } from '@/components/admin/AdminPage';
import { DEFAULT_PRICING, TARIFF_FIELDS, TARIFF_VERSION, tariffRuleProblem } from '@/lib/vtc-pricing';

const FIELDS = [
  ['baseFare', 'Prix de base (€)'], ['perKmRate', 'Par kilomètre (€)'],
  ['perMinRate', 'Par minute (€)'], ['minimumFare', 'Prix minimum (€)'],
  ['supplement', 'Supplément après minimum (€)'],
];
/** Barème d’origine (le code) ou baisse de 10 % de chaque montant, supplément compris. */
const cents = n => Math.round(n * 100) / 100;
/** Prix indicatif d’une course type de 8 km et 15 minutes (avant l’ajustement éventuel de 0,02 €). */
const sample = r => cents(Math.max(r.minimumFare, r.baseFare + 8 * r.perKmRate + 15 * r.perMinRate) + r.supplement);
const ICONS = { economy: Car, comfort: Crown, pet: PawPrint, xl: Users };
const TONES = { economy: 'cyan', comfort: 'gold', pet: 'green', xl: 'violet' };
const presetRules = factor => Object.entries(DEFAULT_PRICING).map(([vehicleType, rule]) => ({
  ...rule, vehicleType, ...Object.fromEntries(TARIFF_FIELDS.map(key => [key, cents(rule[key] * factor)])),
}));
const sameAs = (rules, factor) => !!rules && presetRules(factor).every(p => {
  const r = rules.find(x => x.vehicleType === p.vehicleType);
  return r && TARIFF_FIELDS.every(key => Math.abs(r[key] - p[key]) < 0.001);
});
function AdminPricingPage() {
  const toast = useToast();
  const [rules, setRules] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(null);
  const [provider, setProvider] = useState('auto');
  useEffect(() => {
    let active = true;
    Promise.all([apiFetch('/api/admin/pricing'), apiFetch('/api/admin/address-search-provider')])
      .then(async ([pricing, address]) => {
        const data = await pricing.json();
        if (!pricing.ok) throw new Error(data.error || 'Tarification indisponible');
        const addresses = address.ok ? await address.json() : {};
        if (active) { setRules(data.rules); setProvider(addresses.provider || 'auto'); }
      }).catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, []);
  async function save(rule) {
    const problem = tariffRuleProblem(rule);
    if (problem) { toast(problem, 'error'); return; }
    setSaving(rule.vehicleType);
    try {
      const response = await apiFetch('/api/admin/pricing', { method: 'PUT', body: JSON.stringify({ ...rule, tariffVersion: TARIFF_VERSION }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Enregistrement impossible');
      toast('Barème enregistré pour les prochains devis', 'success');
    } catch (e) { toast(e.message, 'error'); }
    finally { setSaving(null); }
  }
  async function applyPreset(factor) {
    const label = factor === 1 ? 'Revenir aux tarifs d’origine pour toutes les catégories ?' : 'Baisser de 10 % tous les tarifs (prix de base, km, minute, minimum et supplément) ?';
    if (!window.confirm(label + ' Les courses déjà réservées gardent leur prix.')) return;
    setSaving('preset');
    try {
      for (const rule of presetRules(factor)) {
        const response = await apiFetch('/api/admin/pricing', { method: 'PUT', body: JSON.stringify({ ...rule, tariffVersion: TARIFF_VERSION }) });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Enregistrement impossible');
      }
      setRules(presetRules(factor));
      toast(factor === 1 ? 'Tarifs d’origine rétablis' : 'Tarifs baissés de 10 %', 'success');
    } catch (e) { toast(e.message + ' — rechargez la page pour voir les tarifs enregistrés', 'error'); }
    finally { setSaving(null); }
  }
  async function saveProvider(value) {
    setSaving('address');
    try {
      const response = await apiFetch('/api/admin/address-search-provider', { method: 'PUT', body: JSON.stringify({ provider: value }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Enregistrement impossible');
      setProvider(data.provider); toast('Recherche d’adresses enregistrée', 'success');
    } catch (e) { toast(e.message, 'error'); }
    finally { setSaving(null); }
  }
  if (error) return <p role="alert">{error}</p>;
  if (!rules) return <Loading />;
  return <AdminPage accent="#34d399" eyebrow="ARGENT" icon={Euro} title="La tarification." subtitle={<>Barème distance et durée · <strong style={{ color: '#f5f9ff' }}>{sameAs(rules, 1) ? 'Tarifs d’origine' : sameAs(rules, 0.9) ? 'Baisse de 10 % active' : 'Tarifs personnalisés'}</strong> · seuls les nouveaux devis changent</>}
    actions={<>
      <button type="button" className="btn btn-secondary" disabled={saving !== null || sameAs(rules, 0.9)} onClick={() => applyPreset(0.9)}>Baisser tous les tarifs de 10 %</button>
      <button type="button" className="btn btn-primary" disabled={saving !== null || sameAs(rules, 1)} onClick={() => applyPreset(1)}>{saving === 'preset' ? 'Enregistrement…' : 'Revenir aux tarifs d’origine'}</button>
    </>}
    kpis={rules.map(r => ({ label: VEHICLE_LABELS[r.vehicleType], value: Number.isFinite(sample(r)) ? eur(sample(r)) : '—', icon: ICONS[r.vehicleType] || Car, tone: TONES[r.vehicleType] || 'cyan', hint: `Course type 8 km · 15 min · minimum ${eur(r.minimumFare)}` }))}>
    <section className="card card-pad">
      <h2>Règle de calcul</h2>
      <p className="mt-3">Maximum entre le minimum et « base + kilomètres × prix/km + minutes × prix/minute », puis ajout du supplément.</p>
      <p className="small muted mt-2">Le supplément Pet s’ajoute après le minimum, avant l’ajustement éventuel de 0,02 €. Les secondes et les mètres sont conservés jusqu’à l’arrondi final au centime. Un tarif entier reçoit une réduction de 0,02 € si les minimums chauffeurs le permettent : 12,00 € devient 11,98 €. Les tarifs comportant déjà des centimes restent inchangés.</p>
    </section>
    <div className="gap-4" style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(250px,1fr))'}}>
      {rules.map(rule => <section key={rule.vehicleType} className="card card-pad">
        <h2>{VEHICLE_LABELS[rule.vehicleType]}</h2>
        <form onSubmit={event => { event.preventDefault(); save(rule); }}>
          {FIELDS.map(([key, label]) => <label key={key} className="block mt-3"><span className="small">{label}</span><input className="input mt-1" type="number" min="0" max="10000" step="0.01" required value={Number.isFinite(rule[key]) ? rule[key] : ''} onChange={event => {
            const value = event.target.value === '' ? NaN : Number(event.target.value);
            setRules(current => current.map(item => item.vehicleType === rule.vehicleType ? {...item,[key]:value} : item));
          }} /></label>)}
          <p className="small muted mt-4">Commission standard : {DEFAULT_PRICING[rule.vehicleType].platformCommission} % · Frais de réservation : {money(0)}</p>
          <button type="submit" className="btn btn-primary btn-full mt-4" disabled={saving !== null}>{saving === rule.vehicleType ? 'Enregistrement…' : 'Enregistrer'}</button>
        </form>
      </section>)}
    </div>
    <section className="card card-pad">
      <h2>Recherche d’adresses</h2>
      <label className="block mt-3"><span className="small">Service de recherche</span><select className="input mt-1" value={provider} disabled={saving !== null} onChange={event => saveProvider(event.target.value)}>
        <option value="auto">Automatique</option><option value="mapbox">Mapbox</option><option value="osm">OpenStreetMap</option>
      </select></label>
    </section>
  </AdminPage>;
}
export const Route = createFileRoute('/_authenticated/admin/pricing')({
  head: () => ({ meta: [{"title": "Tarification · StrasDrive"}, {"name": "description", "content": "Barème distance et durée des courses StrasDrive."}, {"property": "og:title", "content": "Tarification · StrasDrive"}, {"property": "og:description", "content": "Barème distance et durée des courses StrasDrive."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary"}] }),
  component: () => <AdminLayout><AdminPricingPage /></AdminLayout>,
});
