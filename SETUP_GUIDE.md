# AgriSahaya Project - Local Setup Guide

## ✅ Completed Setup

- ✅ **Node.js v22.12.0** - Installed
- ✅ **npm v10.9.0** - Installed  
- ✅ **Project Dependencies** - Installed (892 packages)
- ✅ **.env file** - Created (ready to configure)
- ⚠️ **Docker Desktop** - Not installed (requires admin rights)

---

## 🚀 Next Steps to Run the Project

### Step 1: Get Firebase Credentials

Since you don't have admin rights for Docker, you'll need to use a **cloud Firebase project** instead of the local emulator.

**Option A: Use Lumen's Existing Firebase Project (RECOMMENDED)**
1. Contact your team (e.g., the project lead or DevOps)
2. Ask for the Firebase Web SDK config for the **staging/development** Firebase project
3. They'll provide these values:
   - `VITE_FIREBASE_API_KEY`
   - `VITE_FIREBASE_AUTH_DOMAIN`
   - `VITE_FIREBASE_PROJECT_ID`
   - `VITE_FIREBASE_STORAGE_BUCKET`
   - `VITE_FIREBASE_MESSAGING_SENDER_ID`
   - `VITE_FIREBASE_APP_ID`
   - `VITE_FIREBASE_MEASUREMENT_ID`

**Option B: Create Your Own Firebase Project (For Testing)**
1. Go to [Firebase Console](https://console.firebase.google.com/)
2. Create a new project
3. Set up:
   - Firestore Database (in test mode for development)
   - Authentication (Phone & Email/Password)
   - Cloud Functions
4. Get the Web SDK config from Project Settings

### Step 2: Configure .env File

1. Open: `.env` (in the project root)
2. Paste the Firebase credentials you got in Step 1
3. Leave `VITE_FIREBASE_EMULATOR_HOST` empty (you're using cloud Firebase)
4. Optionally set `VITE_ENABLE_PUSH=false` for local testing without push notifications

**Example .env file:**
```
VITE_FIREBASE_API_KEY=AIzaSyDxxx...
VITE_FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your-project
VITE_FIREBASE_STORAGE_BUCKET=your-project.appspot.com
VITE_FIREBASE_MESSAGING_SENDER_ID=123456789
VITE_FIREBASE_APP_ID=1:123456789:web:abcdef...
VITE_FIREBASE_MEASUREMENT_ID=G-XXXXXX
VITE_FIREBASE_EMULATOR_HOST=
VITE_ENABLE_PUSH=false
```

### Step 3: Run the Development Server

**For the Mechanic App (Technician UI):**
```bash
npm run dev
```
Then open: http://localhost:5173

**For the Admin App:**
```bash
npm run start -- --config vite.admin.config.ts
```
Then open: http://localhost:5174

### Step 4: Deploy Cloud Functions (if making backend changes)

```bash
cd functions
npm install
npm run build
firebase deploy --only functions
```

---

## 📦 Available npm Scripts

```bash
npm run dev              # Start mechanic app dev server
npm run build            # Build both apps
npm run preview          # Preview production build
npm run typecheck        # Type check with TypeScript
npm run dev:local        # Run with local Firebase emulator (requires Docker)
```

---

## 🐳 Docker Limitation - Workaround

You cannot run the **local Firebase Emulator** without Docker and admin rights. 

**Workaround: Use Cloud Firebase**
- All the core functionality (authentication, Firestore, Cloud Functions) works with cloud Firebase
- The only difference: SMS/OTP will use real Firebase Phone Auth (not the emulator's debug codes)
- For production testing, this is actually **better** as it matches real behavior

---

## 🔧 Troubleshooting

### "node is not found"
Make sure you're using a NEW PowerShell window after installing Node.js. The PATH needs to be refreshed.

### Firebase Config is Missing
Make sure the `.env` file has the Firebase credentials filled in. Without them, the app will show:
```
Error: Firebase config is not provided. Please add Firebase credentials to .env file
```

### "VITE_FIREBASE_PROJECT_ID is not set"
Run: `npm run dev` again after updating the `.env` file

### TypeScript Errors
Run: `npm run typecheck` to see all type errors
Most errors won't block the dev server, but fix them before committing

---

## 📚 Project Structure

```
index.html                 → Mechanic app entry
admin/index.html          → Admin app entry
src/
  mechanic/               → Technician app (MechanicApp.tsx + screens)
  admin/                  → Admin app (AdminApp.tsx + screens)
  shared/                 → Shared components
  services/               → Firebase + API calls
functions/                → Cloud Functions backend
  src/lib/                → Shared helpers (validation, jobs, auth)
docker/                   → Local emulator setup
.env                      → Configuration (create from .env.example)
```

---

## 🚀 Next: Deploy to Android

Once development works:
1. Set up Android SDK in Android Studio
2. Configure `google-services.json` in `android/app/`
3. Run: `npx cap build android`
4. Use Android Studio to build & run on device/emulator

---

## 📞 Support

If you encounter issues:
1. Check this guide's Troubleshooting section
2. Review the [README.md](README.md)
3. Contact the project team

---

**Last Updated:** Dec 8, 2026
**Setup By:** Copilot
