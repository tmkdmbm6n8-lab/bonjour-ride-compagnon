import { createServerFn } from '@tanstack/react-start';
import { getRequestIP } from '@tanstack/react-start/server';
import { z } from 'zod';
const sendSchema = z.object({ email: z.string().trim().email().max(254), phone: z.string().max(40) }).strict();
const verifySchema = z.object({ email: z.string().trim().email().max(254), id: z.string().uuid(), code: z.string().regex(/^\d{6}$/) }).strict();
export const signupSendPhone = createServerFn({ method: 'POST' }).inputValidator(data => sendSchema.parse(data)).handler(async ({ data }) => {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const { sendPhoneCode } = await import('./phone-verification.server');
  return sendPhoneCode(supabaseAdmin, { ...data, scope: 'signup', requester: getRequestIP() || 'unknown' });
});
export const signupVerifyPhone = createServerFn({ method: 'POST' }).inputValidator(data => verifySchema.parse(data)).handler(async ({ data }) => {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const { verifyPhoneCode } = await import('./phone-verification.server');
  return verifyPhoneCode(supabaseAdmin, { ...data, scope: 'signup' });
});
export const validateSignupPhone = createServerFn({ method: 'POST' }).inputValidator(data => z.object({ email: z.string().trim().email(), phone: z.string().max(40), phoneVerificationId: z.string().uuid().optional() }).strict().parse(data)).handler(async ({ data }) => {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const { signupPhoneProof } = await import('./phone-verification.server');
  return signupPhoneProof(supabaseAdmin, data);
});
