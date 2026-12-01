# Our Breakfast — with real phone notifications

This is a small app you install on your Android home screen. When you order breakfast, your wife's phone buzzes, even when the app is closed. You get a buzz when she marks it **Served**. A new breakfast idea also buzzes her so she can approve it.

**How it works:** Supabase stores the menus, stock and orders. A Supabase Edge Function sends the push notifications. Render hosts the app.

Setup takes about 20 minutes, and you only do it once.

---

## 1. Supabase: create the database

1. Create a new project at supabase.com. Call it something like `our-breakfast`.
2. Open **SQL Editor → New query**, paste everything from `supabase/schema.sql`, and click **Run**. This creates the tables, the security rules and the starter breakfasts.
3. Go to **Authentication → Sign In / Providers → Email** and turn **off** "Confirm email". This lets you both sign in right away. It's optional; if you leave it on, confirm the email you get.
4. Go to **Project Settings → API** and copy two things:
   - the **Project URL**
   - the **anon public** key

## 2. Make the push keys (VAPID)

On any computer with Node installed, run:

```
npx web-push generate-vapid-keys
```

Keep the **Public Key** and the **Private Key**. The private key is a secret: never put it in the app or on GitHub.

Also make up a long random password to use as your **webhook secret**, for example `bf-7Kq2...`.

## 3. Deploy the push function

Install the Supabase CLI (`npm i -g supabase`), then run these from this folder:

```
supabase login
supabase link --project-ref YOUR-PROJECT-REF
supabase secrets set VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:you@email.com WEBHOOK_SECRET=...
supabase functions deploy notify --no-verify-jwt
```

`YOUR-PROJECT-REF` is the part of your Project URL before `.supabase.co`.

## 4. Connect the database to the push function

In Supabase, go to **Database → Webhooks → Create a new hook**. Make **two** hooks:

| Name | Table | Events |
|---|---|---|
| `orders-push` | `orders` | Insert, Update |
| `menus-push` | `menus` | Insert, Update |

Set these the same way on both hooks:
- Type: **Supabase Edge Functions**, function **notify**, method **POST**
- Under **HTTP Headers**, add `x-webhook-secret` with your webhook secret from step 2

## 5. Host the app on Render

1. Put this folder in a GitHub repo.
2. On Render, choose **New → Blueprint** and pick the repo. It reads `render.yaml`.
3. When Render asks for the environment variables, fill them in:
   - `SUPABASE_URL`: the Project URL
   - `SUPABASE_ANON_KEY`: the anon public key
   - `VAPID_PUBLIC_KEY`: the **public** VAPID key
4. Deploy. You get a link like `https://our-breakfast.onrender.com`.

Render static sites are free and don't go to sleep, so the app always opens fast.

## 6. Set up both phones

On each phone:

1. Open the Render link in **Chrome**.
2. Tap **Create account** and enter your first name, email and a password.
3. Tap **Turn on** in the yellow bar, then **Allow**.
4. Chrome menu (⋮) → **Add to Home screen / Install app**.

To test it: order something on your phone. Her phone should buzz within a couple of seconds.

---

## Keeping it just for you two

After both of you have created accounts, go to **Authentication → Sign In / Providers** in Supabase and turn **off** "Allow new users to sign up". Nobody else can get in after that.

## If notifications don't arrive

- **Supabase → Edge Functions → notify → Logs:** a 403 means the webhook secret header doesn't match.
- **Android Settings → Apps → Chrome (or Our Breakfast) → Notifications** must be on. Some phones (Xiaomi, Samsung) also need battery optimisation turned off for Chrome.
- Sign out and back in, then tap **Turn on** again. This re-registers the phone.

## Files

```
public/            the app (index.html, app.js, sw.js = notification worker, manifest, icons)
supabase/schema.sql             database, security rules, starter breakfasts
supabase/functions/notify/      sends the pushes
scripts/make-config.js          Render build step that writes public/config.js
render.yaml                     Render setup
```
