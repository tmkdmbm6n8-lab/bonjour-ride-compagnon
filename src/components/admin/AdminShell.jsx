import { useEffect, useState } from "react";
import Link, { usePathname, useSearchParams } from "@/lib/archive-navigation";
import { navigationActive } from "@/lib/navigation-active";
import { useSession, signOut } from "@/lib/archive-auth";
import { KovaLogo } from "@/components/brand/KovaLogo";
import { Avatar } from "@/components/ui/bits";
import { LogOut, Menu, X, Monitor, LayoutGrid } from "lucide-react";
import "@/styles/admin-shell.css";

/** Whether the page runs inside the iPhone/Android app (Capacitor), where the administration is refused. */
export function insideNativeApp() {
  return typeof window !== "undefined" && Boolean(window.Capacitor?.isNativePlatform?.());
}

/**
 * Administration shell, web only: grouped sidebar on a computer; on a phone a top bar, four
 * shortcuts at the bottom and every section in a drawer (the old 17-button grid covered 40 % of the screen).
 * @param {{groups: Array<{title:string, items:Array<{href:string,label:string,icon:any,short?:string}>}>, shortcuts: string[], children:any}} props
 */
export default function AdminShell({ groups, shortcuts, children }) {
  const pathname = usePathname();
  const search = useSearchParams();
  const { data: session } = useSession();
  const user = session?.user;
  const [open, setOpen] = useState(false);
  const [native, setNative] = useState(false);
  const all = groups.flatMap((g) => g.items);
  const current = all.find((item) => navigationActive(item.href, pathname, search, all));
  useEffect(() => setNative(insideNativeApp()), []);
  useEffect(() => setOpen(false), [pathname, search]);
  useEffect(() => {
    if (!open) return undefined;
    const close = (event) => event.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open]);

  if (native) {
    return (
      <div className="adm-blocked">
        <Monitor size={40} />
        <h1>Administration réservée au navigateur</h1>
        <p>Pour des raisons de sécurité, l’espace administrateur n’est pas disponible dans l’application. Ouvrez strasdrive.fr/admin depuis un ordinateur ou le navigateur de votre téléphone.</p>
        <a className="adm-btn" href="/dashboard">Retour à l’application</a>
      </div>
    );
  }

  const link = (item, className) => {
    const active = navigationActive(item.href, pathname, search, all);
    const Icon = item.icon;
    return (
      <Link key={item.href} href={item.href} className={`${className}${active ? " active" : ""}`} aria-current={active ? "page" : undefined}>
        <Icon size={18} strokeWidth={2} />
        <span>{className === "adm-tab" ? item.short || item.label : item.label}</span>
      </Link>
    );
  };
  const nav = (
    <nav className="adm-groups" aria-label="Administration">
      {groups.map((group) => (
        <div key={group.title} className="adm-group">
          <div className="adm-group-title">{group.title}</div>
          {group.items.map((item) => link(item, "adm-link"))}
        </div>
      ))}
    </nav>
  );
  const account = (
    <div className="adm-account">
      <Avatar name={user?.name || ""} src={user?.avatar || ""} size="sm" />
      <div className="adm-account-text">
        <strong>{user?.name || "Administrateur"}</strong>
        <span>{user?.email || ""}</span>
      </div>
      <button type="button" className="adm-icon-btn" onClick={() => signOut({ callbackUrl: "/" })} aria-label="Se déconnecter" title="Se déconnecter">
        <LogOut size={18} />
      </button>
    </div>
  );

  return (
    <div className="adm-shell shell-dark shell-admin">
      <aside className="adm-sidebar">
        <Link href="/admin/dashboard" className="adm-brand" aria-label="Vue d’ensemble">
          <KovaLogo size={28} light />
          <span>Administration</span>
        </Link>
        {nav}
        {account}
      </aside>

      <div className="adm-topbar" role="banner">
        <Link href="/admin/dashboard" aria-label="Vue d’ensemble"><KovaLogo size={26} light /></Link>
        <strong className="adm-topbar-title">{current?.label || "Administration"}</strong>
        <button type="button" className="adm-icon-btn" onClick={() => setOpen(true)} aria-label="Ouvrir le menu" aria-expanded={open}>
          <Menu size={22} />
        </button>
      </div>

      <main className="adm-content content">{children}</main>

      <nav className="adm-tabbar" aria-label="Raccourcis">
        {all.filter((item) => shortcuts.includes(item.href)).map((item) => link(item, "adm-tab"))}
        <button type="button" className={`adm-tab${open ? " active" : ""}`} onClick={() => setOpen(true)}>
          <LayoutGrid size={18} />
          <span>Plus</span>
        </button>
      </nav>

      {open && (
        <div className="adm-drawer-backdrop" onClick={() => setOpen(false)}>
          <div className="adm-drawer" role="dialog" aria-modal="true" aria-label="Menu administration" onClick={(e) => e.stopPropagation()}>
            <div className="adm-drawer-head">
              <strong>Administration</strong>
              <button type="button" className="adm-icon-btn" onClick={() => setOpen(false)} aria-label="Fermer le menu"><X size={22} /></button>
            </div>
            {nav}
            {account}
          </div>
        </div>
      )}
    </div>
  );
}
