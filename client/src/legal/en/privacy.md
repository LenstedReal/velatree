# Privacy Policy

Effective date: 29 November 2026 · Last updated: 20 December 2026

This is an English translation of the Turkish original. If the two versions differ, the Turkish version prevails.

At {{APP_NAME}} we take your privacy seriously. This policy explains which data we process and why, where we store it, and what your rights are. Detailed information for users in Türkiye is in the [KVKK Privacy Notice](/en/legal/kvkk).

## 1. Data controller
{{IDENTITY}} (operator of the {{APP_NAME}} service)

## 2. Data we collect
- **Account data:** email address, display name, public **username**, the avatar you choose, a one-way hash of your password (Argon2id; we never store the password itself), email verification status, sign-up and last sign-in dates, and the version of the terms you accepted.
- **Tree data:** tree name, selected model, scene, tree topper, privacy settings, the 3D positions of ornaments and gifts, and visit count.
- **Messages and gifts:** the notes, letters and gift cards you leave or receive. Contents are stored in the database **encrypted with AES-256-GCM** and are shown to no one until the season lock opens.
- **Sign in with Google:** if you choose this option, the name, email address and Google account ID that Google sends us, used to match your account. We do not access your Google password.
- **Notifications:** your email notification preference; for devices on which you enable browser notifications, the notification endpoint issued by the browser, encryption keys and browser information.
- **Social data:** friend requests and your friend list.
- **Snowflake transactions:** records of earning and spending (type, amount, date). Pırıl's stage is calculated from the number of messages your trees receive and is not stored separately.
- **Stored on your device:** your cookie preference, your 3D display quality preference, the fact that you dismissed the notification suggestion, and the page to return to after verification are kept in your browser's local storage and are not sent to the server. The "story image" is created on your device and is not uploaded to us.
- **Session and security data:** a hash of your session cookie, browser information, a truncated form of your IP address (last segment zeroed), and a one-way fingerprint derived from your IP address for rate limiting and abuse prevention.
- **Payment data:** payments are currently disabled. When they are enabled, the product you buy, your subscription status and your customer ID at the payment provider will be processed; your card details are processed by the payment provider and never reach us.
- **Reports and blocks:** reports you make and senders you block.

## 3. Why we process data
- To provide the service (account, trees, messages) — performance of a contract.
- Security and prevention of abuse and spam — legitimate interest.
- Managing payments and Premium access — performance of a contract and legal obligation.
- Mandatory account emails (verification, password reset, security notices) — performance of a contract.
- Browser and email notifications (a message arriving on your tree, seals opening on 1 January) — at your request; you can turn them off in Settings at any time.
- Showing ads (Google AdSense) — only with your **explicit consent**.

## 4. Who we share data with (service providers)
- **Cloudflare** — domain, security, content delivery and bot verification when you enter the site (Turnstile).
- **Render** — application server.
- **MongoDB Atlas** — database.
- **Oracle Cloud Object Storage** — 3D models and images, if used (contains no personal data).
- **Resend** — sending account and notification emails.
- **Payment provider** — payments are currently disabled; when they are enabled, the provider that processes payments as Merchant of Record will be named here.
- **Google** — Sign in with Google (only if you choose it), fonts (Google Fonts) and, with your consent, ads (AdSense).
- **Browser push services** (Google, Mozilla, Apple, Microsoft) — delivering browser notifications to your device; notification contents are sent to these services encrypted.

Some of these providers are located outside Türkiye; transfers are made with safeguards that comply with the transfer rules of the KVKK and the GDPR. We do not sell your data.

## 4a. Information visible to everyone
Your username, display name and avatar appear on your profile page. "Public" trees may appear in the Discover and Top 100 lists. Trees set to "With link", "Friends" or "Private" are not listed.

## 5. Privacy of letters
Until the lock opens, no one — including the tree owner and, in the ordinary course of operation, us — can view the contents of a letter. The lock depends on the server's clock, not your device's clock. After the lock opens, only the tree owner can see the contents.

## 6. Retention periods
Details are on the [Data Retention and Deletion](/en/legal/retention) page. In short: account data is kept until your account is deleted, sessions for at most 30 days, verification links for 48 hours, password reset links for 30 minutes, and payment event records for 90 days; browser notification subscriptions are deleted when you turn notifications off, sign out, or the device can no longer be reached.

## 7. Your rights
You have the right to access, correct and delete your data, to object to processing, to receive your data in a portable format, and to withdraw your consent. You can download your data as JSON with Settings → **Download my data** and delete it with **Delete my account**. For other requests: {{KVKK_EMAIL}}.

## 8. Children
The service is not directed at children under 13. If we learn that a child under 13 has created an account, we delete the account.

## 9. Security
Passwords are hashed with Argon2id; session cookies are protected with the HttpOnly, Secure and SameSite attributes; message contents are encrypted; all connections use HTTPS. No system is perfect; if a breach occurs, we will inform you and the relevant authorities within the legal deadlines. The principles of liability for interruptions caused by server, payment and other infrastructure providers are set out in Section 9 of the [Terms of Service](/en/legal/terms).

## 10. Changes
When we update this policy, we change the date above and notify you of important changes.
