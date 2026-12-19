# Data Retention and Deletion

This is an English translation of the Turkish original. If the two versions differ, the Turkish version prevails.

We keep your data only as long as necessary. The periods below are applied automatically in the system (MongoDB TTL indexes and in-app checks).

## Retention periods
- **Account data** — until your account is deleted.
- **Trees, ornaments, gifts and messages left on your tree** — until you delete the tree or your account. They are not deleted when the season closes (31 January); they remain as an archive.
- **Friendship records and snowflake transactions** — until you remove the friendship or delete your account.
- **Sessions** — at most 30 days; invalid after 7 days of inactivity.
- **Browser notification subscriptions** — until you turn notifications off, sign out, or the device can no longer be reached.
- **Email verification links** — 48 hours, single use.
- **Password reset links** — 30 minutes, single use.
- **Payment event records (webhooks)** — 90 days.
- **Payment session records** — 30 days.
- **Reports** — until the review is complete, at most 1 year.
- **Server logs** — for the hosting provider's retention period; passwords, cookies, tokens and message contents are never written to logs.
- **Accounting records** — the payment provider, as the seller, is subject to statutory retention periods.

## When you delete your account
- Your account, your trees, all messages, gifts and ornaments left on your trees, your friendships, your snowflake balance and transactions, your sessions, your notification subscriptions, your entitlements and your block list are **permanently deleted**.
- Messages you left on other people's trees are not deleted because they are the recipient's gift; however, they are separated from your identity and appear as **"Anonymous"**.
- Reports you made are kept separated from your identity.
- If you have a renewing Premium Deluxe subscription, you are asked to cancel it first so that you are not charged again.

## Outside the season
The site is closed from 1 February to 23 November; during this period you can still sign in to download your data or delete your account ("My account" at the top of the page).

## Downloading your data
With Settings → **Download my data**, your account, trees, ornament placements, the messages you received (with contents for those that have been unlocked), records of the messages you sent, your entitlements and your sessions are downloaded in JSON format. The contents of messages that are not yet unlocked are not included in the file because of the season lock.

## Backups
The database provider's backups (if any) are kept for at most 35 days and are deleted automatically at the end of that period.

Contact: {{KVKK_EMAIL}}
