# Promo codes — developer PRO unlock

Settings → Subscription → **Promo Code**. The user must be signed in;
promo PRO is tied to their HEEDKEA account (survives new phone/reinstall
via the server check), unlocks every PRO paywall in the app, and opens
the server AI gates (`user_profiles.is_pro`). Safety features are never
paywalled, with or without a code.

No code exists in the app, this repo, or the database in plaintext —
only SHA-256 hashes in `public.promo_codes`.

## One-time setup (developer)

1. Re-run the whole `supabase_schema.sql` in the Supabase SQL editor
   (creates `promo_codes`, `promo_redemptions`, `redeem_promo_code()`).
2. Make sure the api-server (Render) has `SUPABASE_SERVICE_ROLE_KEY`
   set — redemption runs through it. Without it the app honestly says
   promo codes are not available right now.
3. Deploy the api-server and ship a new app build.

## Create / share a code

Pick a long random code (16+ characters). In the Supabase SQL editor,
replace the placeholder with your code and run it — the code itself is
never stored, only its hash:

```sql
insert into public.promo_codes (code_hash, label, max_redemptions)
values (
  encode(sha256(convert_to(upper(replace('YOUR-LONG-CODE-HERE', ' ', '')), 'UTF8')), 'hex'),
  'dev share',
  null            -- null = unlimited; a number caps total redemptions
);
```

Share the code itself privately (it is a bearer secret: anyone signed
in who enters it gets PRO). Use separate labelled codes per audience so
one leak can be revoked without breaking the others. Optional expiry:
set `expires_at` on insert.

## Revoke / audit

```sql
-- stop new redemptions of a code
update public.promo_codes set active = false where label = 'dev share';

-- who redeemed
select user_id, redeemed_at from public.promo_redemptions order by redeemed_at;

-- remove one account's promo PRO
delete from public.promo_redemptions where user_id = '<uuid>';
update public.user_profiles set is_pro = false where id = '<uuid>';
```

Redemption attempts are rate-limited per account (10/hour) on the
api-server, and the RPC is executable by the service role only, so the
limit cannot be bypassed by calling Supabase directly.
