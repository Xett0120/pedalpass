-- PedalPass — one-time mobile guide for newly created accounts (run AFTER 012)
--
-- Existing accounts are marked complete during migration. Accounts created afterward start with NULL,
-- so their first approved mobile sign-in shows the guide on any device.

alter table profiles add column guide_completed_at timestamptz;
update profiles set guide_completed_at = now() where guide_completed_at is null;
