-- Discoveries are now read through /api/discoveries with a server-side identity check.
-- Removing the broad MVP policy prevents browser Supabase clients from reading all rows.

DROP POLICY IF EXISTS "Allow all on discoveries" ON discoveries;
