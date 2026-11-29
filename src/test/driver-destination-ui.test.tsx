import { fireEvent, render, within, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

const request = vi.hoisted(() => vi.fn());
vi.mock('@/lib/archive-fetch', () => ({ apiFetch: request }));
vi.mock('@/lib/archive-auth', () => ({ useSession: () => ({ data: { user: { id: 'driver-test' } } }) }));
vi.mock('@/components/maps/PlaceSearch', () => ({
  default: ({ onSelect }: { onSelect: (place: object) => void }) => (
    <button onClick={() => onSelect({ address: 'Gare de Strasbourg', lat: 48.585, lng: 7.735 })}>
      Gare de Strasbourg
    </button>
  ),
}));

import DriverDestination from '@/components/driver/DriverDestination';

it('active une adresse sélectionnée, affiche le quota serveur puis désactive le mode', async () => {
  const target = { address: 'Gare de Strasbourg', lat: 48.585, lng: 7.735 };
  request.mockResolvedValueOnce({ ok: true, json: async () => ({ active: true, remaining: 1, target }) });
  request.mockResolvedValueOnce({ ok: true, json: async () => ({ active: false, remaining: 1, target: null }) });
  const reload = vi.fn();
  render(<DriverDestination destination={{ active: false, remaining: 2, target: null }} reload={reload} position={target} />);
  const shortcut = screen.getByRole('button', { name: 'Mode Destination' });
  expect(shortcut).not.toHaveClass('is-active');
  fireEvent.click(shortcut);
  expect(screen.getByText('2 / 2 activations restantes aujourd’hui')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Activer' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: target.address }));
  expect(shortcut).not.toHaveClass('is-active');
  fireEvent.click(screen.getByRole('button', { name: 'Activer' }));
  await screen.findByText('Destination active');
  expect(shortcut).toHaveClass('is-active');
  expect(request).toHaveBeenNthCalledWith(1, '/api/drivers/me/destination', {
    method: 'POST', body: JSON.stringify({ action: 'activate', target }),
  });
  expect(screen.getByText('1 / 2 activations restantes aujourd’hui')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Désactiver' }));
  await waitFor(() => expect(screen.queryByText('Destination active')).toBeNull());
  expect(shortcut).not.toHaveClass('is-active');
  expect(screen.getByText('1 / 2 activations restantes aujourd’hui')).toBeTruthy();
});

it('signale un quota indisponible et le recharge après un nouvel essai', async () => {
  const message = 'Le Mode Destination n’est pas encore activé sur le serveur.';
  request.mockResolvedValueOnce({ ok: false, json: async () => ({ error: message }) });
  request.mockResolvedValueOnce({ ok: true, json: async () => ({ active: false, remaining: 2, target: null }) });
  render(<DriverDestination destination={undefined} reload={vi.fn()} position={null} />);
  fireEvent.click(screen.getByRole('button', { name: 'Mode Destination' }));
  expect((await screen.findByRole('alert')).textContent).toBe(message);
  expect(screen.queryByText('Chargement des activations…')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
  expect(await screen.findByText('2 / 2 activations restantes aujourd’hui')).toBeTruthy();
});

it('affiche les cinq raccourcis dans l’ordre et active une adresse personnelle enregistrée', async () => {
  const key = 'strasdrive:destination-shortcuts:driver-test';
  localStorage.removeItem(key);
  const props = { destination: { active: false, remaining: 2, target: null }, reload: vi.fn(), position: null };
  const first = render(<DriverDestination {...props} />);
  fireEvent.click(screen.getByRole('button', { name: 'Mode Destination' }));
  const shortcuts = within(screen.getByRole('group', { name: 'Raccourcis de destination' }));
  expect(shortcuts.getAllByRole('button').map(button => button.getAttribute('aria-label')))
    .toEqual(['Maison', 'Favori', 'Centre-ville', 'Gare', 'Aéroport']);
  fireEvent.click(shortcuts.getByRole('button', { name: 'Centre-ville' }));
  expect(shortcuts.getByRole('button', { name: 'Centre-ville' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: 'Activer' })).toBeEnabled();
  fireEvent(shortcuts.getByRole('button', { name: 'Maison' }), new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
  await screen.findByRole('button', { name: 'Enregistrer' });
  fireEvent.click(screen.getByRole('button', { name: 'Gare de Strasbourg' }));
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  const address = { address: 'Gare de Strasbourg', lat: 48.585, lng: 7.735 };
  expect(JSON.parse(localStorage.getItem(key) || '{}')).toEqual({ home: address });
  first.unmount();

  request.mockClear();
  request.mockResolvedValueOnce({ ok: true, json: async () => ({ active: true, remaining: 1, target: address }) });
  render(<DriverDestination {...props} />);
  fireEvent.click(screen.getByRole('button', { name: 'Mode Destination' }));
  fireEvent.click(screen.getByRole('button', { name: 'Maison' }));
  await screen.findByText('Destination active');
  expect(request).toHaveBeenCalledWith('/api/drivers/me/destination', {
    method: 'POST', body: JSON.stringify({ action: 'activate', target: address }),
  });
  localStorage.removeItem(key);
});
