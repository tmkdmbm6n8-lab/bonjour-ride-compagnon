import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import AdminLayout from '@/components/AdminLayout';
const state = vi.hoisted(() => ({ signOut: vi.fn() }));
vi.mock('@/lib/archive-auth', () => ({ useSession: () => ({ data: { user: { role: 'admin', name: 'Admin' } } }), signOut: state.signOut }));
vi.mock('@/lib/native-push', () => ({ registerDriverPush: vi.fn() }));
vi.mock('@/components/shell/RiderAccountMenu', () => ({ default: () => null }));
vi.mock('@/lib/archive-navigation', () => ({ usePathname: () => '/admin/dashboard', useSearchParams: () => new URLSearchParams(), default: ({ href, children, ...props }: any) => <a href={href} {...props}>{children}</a> }));
afterEach(cleanup);
it('affiche la déconnexion dans la navigation admin et ferme la session', () => {
  render(<AdminLayout><div>Admin</div></AdminLayout>);
  const button = screen.getAllByRole('button', { name: 'Se déconnecter' })[0];
  if (!button) throw new Error('Bouton de déconnexion introuvable');
  expect(button.closest('.adm-sidebar')).toBeTruthy();
  fireEvent.click(button);
  expect(state.signOut).toHaveBeenCalledWith({ callbackUrl: '/' });
});
