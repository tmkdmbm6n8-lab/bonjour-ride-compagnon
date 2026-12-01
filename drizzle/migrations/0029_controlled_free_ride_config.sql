ALTER TABLE public.lucky_wheel_settings
  ADD COLUMN IF NOT EXISTS controlled_offer_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS controlled_driver_emails text[] NOT NULL DEFAULT ARRAY['world.poker74@gmail.com']::text[];
-- Configuration only: activation of the controlled draw requires a separate
-- transactional reservation and dispatch implementation. No public draw changes.
