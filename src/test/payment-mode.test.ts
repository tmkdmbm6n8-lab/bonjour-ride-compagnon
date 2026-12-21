import { describe, it, expect, vi, beforeEach } from 'vitest';
const mocks = vi.hoisted(() => ({ account: vi.fn(), rpc: vi.fn(), from: vi.fn() }));
vi.mock('../lib/stripe.server', () => ({ createStripeClient: () => ({ accounts: { retrieve: mocks.account } }) }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: { from: mocks.from, rpc: mocks.rpc } }));
import { changePaymentEnvironment, withPaymentLease, trackedCheckout, finishTrackedCheckout } from '../lib/payment-mode.server';
beforeEach(() => { vi.clearAllMocks(); });
describe('bascule des paiements', () => {
  it('exige une confirmation explicite', async () => {
    await expect(changePaymentEnvironment({ rpc: mocks.rpc }, 'admin', { environment: 'live', expected: 'sandbox' })).rejects.toThrow('Confirmez');
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it('refuse le réel lorsque Stripe interdit les débits', async () => {
    mocks.account.mockResolvedValue({ charges_enabled: false });
    await expect(changePaymentEnvironment({ rpc: mocks.rpc }, 'admin', { environment: 'live', expected: 'sandbox', confirm: true })).rejects.toThrow('Stripe');
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it('ne contourne pas le blocage SQL des opérations en cours', async () => {
    mocks.account.mockResolvedValue({ charges_enabled: true });
    mocks.rpc.mockResolvedValue({ error: { message: 'Paiement en cours' } });
    await expect(changePaymentEnvironment({ rpc: mocks.rpc }, 'admin', { environment: 'live', expected: 'sandbox', confirm: true })).rejects.toThrow('Paiement en cours');
  });
  it('refuse de commencer un paiement sans verrou durable', async () => {
    mocks.rpc.mockResolvedValue({ error: { message: 'refus' } });
    const run = vi.fn();
    await expect(withPaymentLease(run)).rejects.toThrow('indisponible');
    expect(run).not.toHaveBeenCalled();
  });
  it('libère le verrou après un échec sans cacher cet échec', async () => {
    mocks.rpc.mockResolvedValue({ data: 'lease', error: null });
    const eq = vi.fn().mockResolvedValue({ error: null });
    mocks.from.mockReturnValue({ delete: () => ({ eq }) });
    await expect(withPaymentLease(async () => { throw new Error('refus bancaire'); })).rejects.toThrow('refus bancaire');
    expect(eq).toHaveBeenCalledWith('id', 'lease');
  });
});


describe('pages de paiement ouvertes', () => {
  it('ne crée aucune page bancaire si le suivi durable échoue', async () => {
    mocks.from.mockReturnValue({ select: () => ({ eq: () => ({ single: async () => ({ data: { environment: 'live' }, error: null }) }) }) });
    const create = vi.fn();
    const insert = vi.fn().mockResolvedValue({ error: { message: 'base indisponible' } });
    await expect(trackedCheckout({ from: () => ({ insert }) }, { checkout: { sessions: { create } } }, { client_reference_id: 'rider' })).rejects.toThrow('aucun paiement lancé');
    expect(create).not.toHaveBeenCalled();
  });
  it('garde un enregistrement avant de remettre une page Stripe au passager', async () => {
    mocks.from.mockReturnValue({ select: () => ({ eq: () => ({ single: async () => ({ data: { environment: 'live' }, error: null }) }) }) });
    const insert = vi.fn().mockResolvedValue({ error: null });
    const select = vi.fn().mockResolvedValue({ data: [{ id: 'operation' }], error: null });
    const update = vi.fn().mockReturnValue({ eq: () => ({ select }) });
    const create = vi.fn().mockResolvedValue({ id: 'cs_live', client_secret: 'test-secret' });
    await trackedCheckout({ from: () => ({ insert, update }) }, { checkout: { sessions: { create } } }, { client_reference_id: 'rider' });
    expect(insert.mock.invocationCallOrder[0]).toBeLessThan(create.mock.invocationCallOrder[0] ?? Infinity);
    expect(update).toHaveBeenCalledWith({ session_id: 'cs_live' });
    expect(create.mock.calls[0]?.[0].metadata.paymentOperationId).toBeTruthy();
  });
  it('ne libère pas une page de paiement encore ouverte', async () => {
    const from = vi.fn();
    await expect(finishTrackedCheckout({ from }, { id: 'cs_live', status: 'open', payment_status: 'unpaid', metadata: { paymentOperationId: 'operation' } }, 'expired')).rejects.toThrow('non confirmé');
    expect(from).not.toHaveBeenCalled();
  });
});
