import DriverPageClose from "@/components/driver/DriverPageClose";
import {createFileRoute} from '@tanstack/react-router';
import DriverLayout from '@/components/DriverLayout';
import {apiFetch as fetch} from '@/lib/archive-fetch';
'use client';

import { useEffect, useState } from 'react';
import { Layers } from 'lucide-react';
import ProfileCard from '@/components/profile/ProfileCard';
import DriverVehicleCard from '@/components/driver/DriverVehicleCard';
import DocumentsCard from '@/components/driver/DocumentsCard';
import { useToast } from '@/components/ui/Toast';
import { VEHICLE_LABELS } from '@/components/ui/bits';

function LowerClassesCard({ driver, onSaved }) {
  const toast = useToast();
  const [busy, setBusy] = useState(null);
  if (!driver) return null;
  const own = driver.vehicleClass || 'economy';
  const options = driver.lowerClasses || [];
  const accepted = driver.acceptsClasses || [];

  async function toggle(cls) {
    const next = accepted.includes(cls) ? accepted.filter((c) => c !== cls) : [...accepted, cls];
    setBusy(cls);
    try {
      const res = await fetch('/api/drivers/me/classes', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ acceptsClasses: next }),
      });
      const data = await res.json();
      if (!res.ok) toast(data.error || 'Impossible d’enregistrer', 'error');
      else {
        onSaved(data.driver);
        toast(next.includes(cls) ? `Vous recevrez aussi les courses ${VEHICLE_LABELS[cls]}, au tarif ${VEHICLE_LABELS[cls]}` : `Vous ne recevrez plus les courses ${VEHICLE_LABELS[cls]}`, 'success');
      }
    } catch {
      toast('Impossible d’enregistrer', 'error');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="card card-pad mt-4">
      <h3 className="flex items-center gap-2 mb-2" style={{ fontSize: '1.05rem' }}>
        <Layers size={19} /> Courses de gamme inférieure
      </h3>
      {options.length === 0 ? (
        <p className="tiny muted">Votre gamme ({VEHICLE_LABELS[own]}) reçoit uniquement ses propres courses.</p>
      ) : (
        <>
          <p className="tiny muted mb-3">
            Votre gamme : {VEHICLE_LABELS[own]}. Cochez les gammes inférieures que vous acceptez aussi. Une course d’une gamme inférieure est payée au tarif de cette gamme.
          </p>
          <div className="flex-col gap-2">
            {options.map((cls) => (
              <label key={cls} className="flex items-center gap-3 small" style={{ cursor: 'pointer', fontWeight: 600 }}>
                <input
                  type="checkbox"
                  checked={accepted.includes(cls)}
                  disabled={busy !== null}
                  onChange={() => toggle(cls)}
                />
                Accepter les courses {VEHICLE_LABELS[cls]} (tarif {VEHICLE_LABELS[cls]})
                {busy === cls && <span className="spinner" />}
              </label>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function DriverProfilePage() {
  const [driver, setDriver] = useState(null);

  useEffect(() => {
    let ignore = false;
    (async () => {
      try {
        const res = await fetch('/api/drivers/me');
        if (res.ok) {
          const { driver: d } = await res.json();
          if (!ignore) {
            setDriver(d);
          }
        }
      } catch { /* ignore */ }
    })();
    return () => { ignore = true; };
  }, []);

  return (
    <div className="content-pad driver-account-page" style={{ maxWidth: 640 }}>
      <div className="driver-account-heading"><h1 className="page-title">Véhicule & Documents</h1><DriverPageClose label="Fermer Véhicule et Documents" /></div>
      <p className="page-sub mb-6">Votre compte, votre véhicule et vos documents</p>

      <ProfileCard mode="driver">
        <DriverVehicleCard driver={driver} />
        <LowerClassesCard driver={driver} onSaved={setDriver} />
        <div id="driver-documents"><DocumentsCard /></div>
      </ProfileCard>
    </div>
  );
}

export const Route=createFileRoute('/_authenticated/driver/profile')({head:()=>({meta:[{title:"Profil chauffeur · StrasDrive"},{name:'description',content:"StrasDrive — profil chauffeur, service de mise en relation VTC et tarifs en euros."},{property:'og:title',content:"Profil chauffeur · StrasDrive"},{property:'og:description',content:"StrasDrive — profil chauffeur, service de mise en relation VTC et tarifs en euros."},{property:'og:type',content:'website'},{name:'twitter:card',content:'summary_large_image'}]}),component:() => <DriverLayout><DriverProfilePage/></DriverLayout>});
