import { useEffect } from 'react';
import SiteHeader from '@/components/shell/SiteHeader';
import SiteFooter from '@/components/shell/SiteFooter';
import { useSearchParams } from '@/lib/archive-navigation';

let insideApp = false;

/** Avec « ?app=1 » (fenêtre des apps) : le texte seul, en noir, sans menu ni pied de page du site. */
export default function PublicLayout({ children }) {
  const app = useSearchParams().get('app') === '1' || insideApp;
  useEffect(() => { if (app) insideApp = true; }, [app]);
  if (app) return <main className="sd-in-app">{children}</main>;
  return (
    <div style={{ background: 'var(--bg)', minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <SiteHeader />
      <main style={{ flex: 1 }}>{children}</main>
      <SiteFooter />
    </div>
  );
}
