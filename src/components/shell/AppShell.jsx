"use client";

import { useEffect, useRef } from "react";
import Link from "@/lib/archive-navigation";
import { usePathname, useSearchParams } from "@/lib/archive-navigation";
import { navigationActive } from "@/lib/navigation-active";
import { useSession, signOut } from "@/lib/archive-auth";
import RiderAccountMenu from "@/components/shell/RiderAccountMenu";
import { LogOut } from "lucide-react";
import { KovaLogo } from "@/components/brand/KovaLogo";
import { Avatar } from "@/components/ui/bits";

/**
 * Authenticated app shell: sidebar on desktop, bottom tab bar on mobile.
 * @param {{nav: Array<{href:string,label:string,compactLabel?:string,icon:any}>, children:any}} props
 */
export default function AppShell({ nav, children, variant = "default" }) {
  const shellRef = useRef(null);
  const sidebarRef = useRef(null);
  const contentRef = useRef(null);
  useEffect(() => {
    const sidebar = sidebarRef.current;
    const update = () =>
      shellRef.current?.style.setProperty("--shell-nav-height", `${sidebar.getBoundingClientRect().height}px`);
    update();
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(update);
    observer.observe(sidebar);
    return () => observer.disconnect();
  }, []);
  const pathname = usePathname();
  const search = useSearchParams();
  useEffect(() => {
    if (!pathname.startsWith("/driver/")) return;
    const frame = requestAnimationFrame(() => {
      if (contentRef.current) contentRef.current.scrollTop = 0;
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    });
    return () => cancelAnimationFrame(frame);
  }, [pathname]);
  const { data: session } = useSession();
  const user = session?.user;
  const homeHref =
    variant === "rider"
      ? "/dashboard"
      : user?.role === "driver"
        ? "/driver/dashboard"
        : user?.role === "admin"
          ? "/admin/dashboard"
          : "/dashboard";

  return (
    <div
      ref={shellRef}
      className={`shell ${variant === "rider" ? "shell-rider" : variant === "admin" ? "shell-admin" : variant === "driver" ? "shell-driver" : ""} shell-dark`}
    >
      <style>{`.nav-item[data-nav="reservations"].active, .nav-item[data-nav="reservations"].active svg { color: #60a5fa !important; stroke: #60a5fa !important; } .nav-item[data-nav="reservations"].active::before { background: #60a5fa !important; } .drv-res-theme { --gold-500: #60a5fa; --gold-600: #60a5fa; --gold-700: #3b82f6; } .drv-res-theme .btn-primary { background: #3b82f6; border-color: #3b82f6; color: #fff; }`}</style>
      <aside ref={sidebarRef} className="sidebar">
        <div className="sidebar-brand">
          <Link href={homeHref} aria-label="Accueil StrasDrive">
            <KovaLogo size={30} light={true} />
          </Link>
        </div>

        <nav className="sidebar-nav" aria-label="Navigation principale">
          {nav.map(({ href, label, compactLabel, icon: Icon, badge }) => {
            const active = navigationActive(href, pathname, search, nav);
            return (
              <Link
                key={href}
                href={href}
                data-nav={href === "/driver/reservations" && active ? "reservations" : undefined}
                style={href === "/driver/reservations" && active ? { color: "#60a5fa" } : undefined}
                className={`nav-item ${active ? "active" : ""}`}
                activeProps={{}}
                activeOptions={{ exact: true, includeSearch: true }}
                aria-label={compactLabel ? label : undefined}
                aria-current={active ? "page" : undefined}
              >
                <span style={{ position: "relative", display: "inline-flex" }}>
                  <Icon
                    size={19}
                    strokeWidth={2}
                    {...(href === "/driver/reservations" && active ? { color: "#60a5fa" } : {})}
                  />
                  {Number(badge) > 0 && (
                    <span
                      style={{
                        position: "absolute",
                        top: -7,
                        right: -10,
                        background: "#ff335c",
                        color: "#fff",
                        borderRadius: 999,
                        padding: "1px 5px",
                        fontSize: 10,
                        fontWeight: 800,
                        lineHeight: 1.2,
                        boxShadow: "0 0 6px rgba(255,51,92,.8)",
                      }}
                    >
                      {badge}
                    </span>
                  )}
                </span>
                <span className={compactLabel ? "nav-label-full" : "nav-label"}>{label}</span>
                {compactLabel && (
                  <span className="nav-label-compact" aria-hidden="true">
                    {compactLabel}
                  </span>
                )}
              </Link>
            );
          })}
          {variant === "admin" && (
            <button
              type="button"
              className="nav-item admin-signout"
              onClick={() => signOut({ callbackUrl: "/" })}
              aria-label="Se déconnecter"
            >
              <LogOut size={19} />
              <span>Déconnexion</span>
            </button>
          )}
        </nav>

        <div className="sidebar-footer">
          {variant === "rider" && <RiderAccountMenu user={user} />}
          <div className={variant === "rider" ? "rider-legacy-user" : undefined}>
            <div className="sidebar-user">
              {pathname.startsWith("/driver/") ? (
                <Link
                  href="/driver/profile"
                  className="sidebar-driver-profile"
                  aria-label="Ouvrir mon profil chauffeur"
                >
                  <Avatar name={user?.name || ""} src={user?.avatar || ""} size="sm" />
                </Link>
              ) : (
                <Avatar name={user?.name || ""} src={user?.avatar || ""} size="sm" />
              )}
              <div className="flex-1 truncate">
                <div className="small truncate" style={{ fontWeight: 600 }}>
                  {user?.name || "—"}
                </div>
                <div className="tiny muted truncate">@{user?.username || ""}</div>
              </div>
              {variant !== "admin" && (
                <button
                  className="btn btn-ghost btn-icon"
                  style={{ minHeight: 36, width: 36 }}
                  onClick={() => signOut({ callbackUrl: "/" })}
                  aria-label="Se déconnecter"
                  title="Se déconnecter"
                >
                  <LogOut size={17} />
                </button>
              )}
            </div>
          </div>
        </div>
      </aside>

      <main ref={contentRef} className="content">
        {children}
      </main>
    </div>
  );
}
