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
