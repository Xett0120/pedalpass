-- New bike registration must go through the RPC that saves the pairing code.
revoke execute on function public.add_or_restore_bike(text, text, text) from public, anon, authenticated;
revoke insert on public.bikes from public, anon, authenticated;
