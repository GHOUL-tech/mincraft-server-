# Setup Instructions — The Lost Soles

## 1. Firebase Configuration
Firebase has been provisioned in `firebase-applet-config.json` and wired in `src/lib/firebase.ts`.
To connect a different Firebase project later, update `firebase-applet-config.json` or replace the config object in `src/lib/firebase.ts` (`apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, `appId`).

### Enable Additional Providers in Firebase Console
1. **Authentication -> Sign-in method**:
   - **Google** is pre-configured.
   - To enable direct **Email/Password** player sign-in without Google link, enable the **Email/Password** provider in Firebase Console -> Authentication -> Sign-in method.
2. **Firebase Storage**:
   - Open Firebase Console -> **Storage** -> Get Started, then deploy the rules from `storage.rules` so approved players can upload screenshots to `community/{userId}/`.

## 2. EmailJS Configuration
Open `src/lib/emailjs.ts` or configure these keys in your environment / Secrets panel:
- `VITE_EMAILJS_SERVICE_ID`
- `VITE_EMAILJS_TEMPLATE_ID`
- `VITE_EMAILJS_PUBLIC_KEY`

Recommended EmailJS template variables:
- `{{to_name}}` — Player OC Name
- `{{to_email}}` — Player Email Address
- `{{ign}}` — Minecraft In-Game Name
- `{{server_ip}}` — Official Server IP / ID
- `{{server_code}}` — Personal Secret Server Code
- `{{server_name}}` — `The Lost Soles`

## 3. Initializing the Default Super Admin (`Rahin`) & `Admin Team` Profile
1. Click the word **`REALM`** in the hero subtitle on the Home page (or **`realm`** in the footer) to open the **Admin Portal** login modal.
2. Enter:
   - **Admin ID:** `Rahin`
   - **Password:** `rahin5566` *(verified server-side via `scrypt`; override anytime via `SUPER_ADMIN_PASSWORD` env var)*
3. Click **Unlock Admin Portal** to sign directly into the Command Center with Super Admin privileges (`max 2` Super Admin slots, `max 3` Guild Master Admin Supervisor slots).
4. Approved players can sign in directly on the **Login / Register** page using their registered email and password.
5. Any staff member commenting from **Admin Portal -> Post List** or publishing announcements automatically posts under the unified **`Admin Team`** badge.

## 4. Real-Time Sync Between AI Studio & Vercel
By default, AI Studio stores data in its local container (`.data/realm_state.json`), which Vercel cannot access across separate servers. To sync all users, admins, news, community posts, uploaded screenshots, and settings in real time between AI Studio and Vercel:
1. Create a free Redis database in **Vercel -> Storage -> Upstash Redis** (or at [upstash.com](https://upstash.com)).
2. Copy `KV_REST_API_URL` and `KV_REST_API_TOKEN` (or `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`).
3. Add those **exact same two environment variables** in **both**:
   - **Vercel Project -> Settings -> Environment Variables**
   - **AI Studio -> Settings -> Secrets**
4. Also set a matching `SESSION_SECRET` in both places so tokens stay valid across restarts. Once connected, AI Studio automatically seeds your existing local realm data and screenshots into the shared database on first request, and every change made on either site updates the other automatically.

## 5. Secondary Backup in Google Sheets (Google Apps Script)
All changes save to **Firebase / primary database first** and then automatically push a secondary backup snapshot (with password hashes stripped) into a Google Spreadsheet via Apps Script:
1. Open [Google Sheets](https://sheets.google.com) and create a new spreadsheet (e.g. `The Lost Soles — Backup DB`).
2. Open **Extensions -> Apps Script**, replace the default code with the entire contents of `google-apps-script/Code.gs`, and save.
3. *(Recommended)* In Apps Script **Project Settings -> Script Properties**, add:
   - **Property:** `SYNC_SECRET`
   - **Value:** Any long random secret string (must match `GOOGLE_SHEETS_SYNC_SECRET` below).
4. Click **Deploy -> New deployment -> Web app**:
   - **Execute as:** `Me`
   - **Who has access:** `Anyone`
5. Authorize the script when prompted and copy the generated `/exec` Web App URL (`https://script.google.com/macros/s/.../exec`).
6. Add `GOOGLE_SHEETS_APP_SCRIPT_URL` and `GOOGLE_SHEETS_SYNC_SECRET` to **both**:
   - **AI Studio -> Settings -> Secrets**
   - **Vercel Project -> Settings -> Environment Variables**
7. Once deployed, every registration, player approval, ban, community post, comment, announcement, admin change, support message, and server config update will first save to Firebase/primary storage and immediately back up to 14 organized tabs in your spreadsheet (`Server_Config`, `Pending_Users`, `Users`, `Admins`, `News`, `Community_Posts`, `Post_Comments`, `Reports`, `Admin_Applications`, `Ban_Requests`, `Promotion_Requests`, `Support_Messages`, `Audit_Logs`, and `Sync_History`). Super Admins can also trigger a manual full sync anytime from **Admin Portal -> Overview -> Backup to Google Sheets**.
