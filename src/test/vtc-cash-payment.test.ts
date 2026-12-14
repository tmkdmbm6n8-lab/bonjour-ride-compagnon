import {describe,it,expect} from 'vitest';
import {bookingPaymentProblem,cashDriverWalletEntry,paymentMethodOf} from '@/lib/vtc-pricing';
import {cashRideAllowed} from '@/lib/security.server';
import {sanitizeSecuritySettings} from '@/lib/security-config';
describe('Paiement en espèces',()=>{
 it('a cash ride can be booked with an empty wallet',()=>expect(bookingPaymentProblem('cash',0,27)).toBeNull());
 it('a wallet ride still needs enough balance',()=>expect(bookingPaymentProblem('wallet',10,27)).toMatch(/Solde insuffisant/));
 it('unknown methods fall back to the wallet',()=>expect(paymentMethodOf('carte')).toBe('wallet'));
 it('on a 27 € cash ride paying the driver 24.60 €, 2.40 € is taken from the driver wallet',()=>expect(cashDriverWalletEntry({total:27,driverEarnings:24.6})).toBe(-2.4));
});

describe('Protection de la redevance espèces', () => {
 const settings = {enabled: true, cashDebtLimit: true};
 const ride = {payment: {method: 'cash'}, fare: {total: 400, platformFee: 40}};

 it('autorise une course de 400 € avec 40 € de commission depuis 19 € de dette', () => {
  expect(cashRideAllowed(ride, -19, settings)).toBe(true);
 });
 it('ne plafonne pas le prix en espèces même avec un ancien réglage à 30 €', () => {
  expect(cashRideAllowed(ride, 0, {...settings, cashFareCap: true})).toBe(true);
 });
 it('bloque les nouvelles espèces après dépassement et les rétablit sous 20 €', () => {
  const afterSettlement = -19 + cashDriverWalletEntry({total: 400, driverEarnings: 360});
  expect(afterSettlement).toBe(-59);
  expect(cashRideAllowed(ride, afterSettlement, settings)).toBe(false);
  expect(cashRideAllowed(ride, afterSettlement + 39, settings)).toBe(false);
  expect(cashRideAllowed(ride, afterSettlement + 39.01, settings)).toBe(true);
 });
 it('autorise 19,99 € de dette mais pas 20 €', () => {
  expect(cashRideAllowed(ride, -19.99, settings)).toBe(true);
  expect(cashRideAllowed(ride, -20, settings)).toBe(false);
 });
 it('permet à l’admin de désactiver la limite ou le module', () => {
  expect(cashRideAllowed(ride, -59, {...settings, cashDebtLimit: false})).toBe(true);
  expect(cashRideAllowed(ride, -59, {...settings, enabled: false})).toBe(true);
 });
 it('ne bloque pas les paiements carte ou portefeuille à cause de la dette espèces', () => {
  expect(cashRideAllowed({...ride, payment: {method: 'card'}}, -59, settings)).toBe(true);
  expect(cashRideAllowed({...ride, payment: {method: 'wallet'}}, -59, settings)).toBe(true);
 });
 it('retire l’ancien réglage de plafond lors de la normalisation', () => {
  const normalized = sanitizeSecuritySettings({financialSafety: {...settings, cashFareCap: true}});
  expect(normalized['financialSafety']).not.toHaveProperty('cashFareCap');
  expect(normalized['financialSafety']).toHaveProperty('cashDebtLimit', true);
 });
 it('refuse les espèces si le solde actuel est indisponible', () => {
  expect(cashRideAllowed(ride, null, settings)).toBe(false);
  expect(cashRideAllowed(ride, NaN, settings)).toBe(false);
 });
});

import {test} from "vitest";
test('cash debt exemption: -30 € cash ride allowed only when the admin flag is on', () => {
  const s = {enabled: true, cashDebtLimit: true};
  const cashRide = {payment: {method: 'cash'}};
  expect(cashRideAllowed(cashRide, -30, s, true)).toBe(true);
  expect(cashRideAllowed(cashRide, -30, s, false)).toBe(false);
});
