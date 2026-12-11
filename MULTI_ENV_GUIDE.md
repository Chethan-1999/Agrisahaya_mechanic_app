# Firebase Multi-Environment Setup Guide

## 🔍 Current Setup Analysis

**Current State:**
```
✓ One Firebase Project: agrisahay-mechanic-app
✓ Single .env file pointing to production DB
✗ No test/staging environment separation
✗ All testing done against production data (RISKY!)
```

**Problem:**
- Every code change, test, or update affects production database
- No way to test authentication flows safely
- Risk of corrupting production data
- No way to test with different settings without affecting real users

---

## 💰 FREE Options for Multi-Environment Setup (NO EXTRA CHARGE!)

### **Option 1: Multiple Firebase Projects (RECOMMENDED) ✅**

Create **2 separate Firebase projects** in the same Google Cloud account:
1. **agrisahay-mechanic-app-prod** → Production
2. **agrisahay-mechanic-app-dev** → Development/Testing

**Cost:** FREE! Firebase Spark Plan allows multiple projects
- Each project gets: 1GB Firestore storage, 50k reads/day, 20k writes/day
- Completely free tier for both
- Scale as needed

**Setup Steps:**

1. **Go to Firebase Console:**
   ```
   https://console.firebase.google.com/
   ```

2. **Create New Project:**
   - Click "Add Project"
   - Name: `agrisahay-mechanic-app-dev`
   - Disable Google Analytics (free tier doesn't need it)
   - Create project

3. **Set up Firestore in Dev Project:**
   - Firestore Database → Create Database
   - Start in Test Mode (allow all reads/writes)
   - Region: same as production (asia-south1)

4. **Set up Authentication in Dev Project:**
   - Authentication → Sign-in providers
   - Enable: Phone, Email/Password, Google (optional)

5. **Copy Web SDK Config:**
   - Project Settings → Your apps → Web
   - Copy the config

6. **Create `.env.dev` file:**
   ```bash
   VITE_FIREBASE_API_KEY=<dev-api-key>
   VITE_FIREBASE_AUTH_DOMAIN=agrisahay-mechanic-app-dev.firebaseapp.com
   VITE_FIREBASE_PROJECT_ID=agrisahay-mechanic-app-dev
   VITE_FIREBASE_STORAGE_BUCKET=agrisahay-mechanic-app-dev.firebasestorage.app
   VITE_FIREBASE_MESSAGING_SENDER_ID=<dev-sender-id>
   VITE_FIREBASE_APP_ID=<dev-app-id>
   VITE_FIREBASE_MEASUREMENT_ID=<dev-measurement-id>
   VITE_ENABLE_PUSH=false
   ```

7. **Create `.env.prod` file:**
   ```bash
   # Copy your current .env content here (keep production values)
   VITE_FIREBASE_API_KEY=AIzaSyCtsA45E6ZMJ3wQnhuYeciGODVIQFWc3ZU
   VITE_FIREBASE_AUTH_DOMAIN=agrisahay-mechanic-app.firebaseapp.com
   VITE_FIREBASE_PROJECT_ID=agrisahay-mechanic-app
   ...
   ```

8. **Update `.gitignore`:**
   ```bash
   .env
   .env.local
   .env.prod
   .env.dev
   ```

9. **Create environment switching script:**
   ```bash
   # setup-env.sh (or setup-env.bat for Windows)
   
   if [ "$1" = "dev" ]; then
     cp .env.dev .env
     echo "✓ Switched to DEV environment"
   elif [ "$1" = "prod" ]; then
     cp .env.prod .env
     echo "✓ Switched to PROD environment"
   else
     echo "Usage: ./setup-env.sh [dev|prod]"
   fi
   ```

---

### **Option 2: Firestore Database Collections Separation (LIGHTWEIGHT)**

Keep one Firebase project, but separate data by environment using Firestore collections.

**Pros:**
- Single project to manage
- Simple to implement
- No extra Firebase projects

**Cons:**
- More manual management
- Less clean separation
- Still need careful Firestore rules

**How:**
```firestore
dev/
  users/
  jobs/
  settings/
prod/
  users/
  jobs/
  settings/
```

---

### **Option 3: Hybrid Approach (BEST FOR PERSONAL PROJECT)**

- **Dev Project:** For daily testing (use locally)
- **Prod Project:** Current one (production data)
- **Local Emulator:** For initial feature testing (free, no Firebase calls)

**Workflow:**
```
1. Write code → Test with Emulator
2. Manual testing → Switch to Dev project → Test
3. Code review/approval → Switch to Prod
4. Deploy
```

---

## 🚀 Implementation Guide

### **Step 1: Create Dev Firebase Project**

1. Go to [Firebase Console](https://console.firebase.google.com/)
2. Click "Add Project"
3. Name: `agrisahay-mechanic-app-dev`
4. Disable Analytics
5. Create

### **Step 2: Set up Dev Project Services**

**Firestore:**
- Firestore Database → New Database
- Test Mode → Create
- Region: `asia-south1` (same as prod)

**Authentication:**
- Authentication → Sign-in method
- Phone Authentication → Enable
- Email/Password → Enable

**Cloud Functions:**
- Copy your production functions to this project
- Deploy: `firebase deploy --project agrisahay-mechanic-app-dev`

### **Step 3: Get Dev Firebase Credentials**

1. Project Settings → Your apps → Web
2. Copy config → save to `.env.dev`

### **Step 4: Create Environment Manager**

Create `.env.development` and `.env.production`:

```bash
# .env.development
VITE_FIREBASE_PROJECT_ID=agrisahay-mechanic-app-dev
VITE_FIREBASE_API_KEY=<dev-key>
VITE_FIREBASE_AUTH_DOMAIN=agrisahay-mechanic-app-dev.firebaseapp.com
VITE_FIREBASE_STORAGE_BUCKET=agrisahay-mechanic-app-dev.firebasestorage.app
VITE_FIREBASE_MESSAGING_SENDER_ID=<dev-sender>
VITE_FIREBASE_APP_ID=<dev-app-id>
VITE_FIREBASE_MEASUREMENT_ID=<dev-measurement>
VITE_ENABLE_PUSH=false
VITE_ENV_NAME=development
```

```bash
# .env.production
VITE_FIREBASE_PROJECT_ID=agrisahay-mechanic-app
VITE_FIREBASE_API_KEY=AIzaSyCtsA45E6ZMJ3wQnhuYeciGODVIQFWc3ZU
VITE_FIREBASE_AUTH_DOMAIN=agrisahay-mechanic-app.firebaseapp.com
VITE_FIREBASE_STORAGE_BUCKET=agrisahay-mechanic-app.firebasestorage.app
VITE_FIREBASE_MESSAGING_SENDER_ID=968202600299
VITE_FIREBASE_APP_ID=1:968202600299:web:a615970a6a93e62b81d62e
VITE_FIREBASE_MEASUREMENT_ID=G-TFCHKKPH9V
VITE_ENABLE_PUSH=false
VITE_ENV_NAME=production
```

### **Step 5: Update package.json Scripts**

```json
{
  "scripts": {
    "dev": "npm run dev:dev",
    "dev:dev": "VITE_ENV=development vite",
    "dev:prod": "VITE_ENV=production vite",
    "build": "VITE_ENV=production tsc --noEmit && vite build",
    "build:dev": "VITE_ENV=development tsc --noEmit && vite build",
    "preview": "VITE_ENV=production vite preview"
  }
}
```

### **Step 6: Create Quick Switch Script**

**For Windows (`switch-env.bat`):**
```batch
@echo off
if "%1%"=="dev" (
  copy .env.development .env
  echo [+] Switched to DEVELOPMENT environment
  echo Firebase Project: agrisahay-mechanic-app-dev
) else if "%1%"=="prod" (
  copy .env.production .env
  echo [+] Switched to PRODUCTION environment
  echo Firebase Project: agrisahay-mechanic-app
) else (
  echo Usage: switch-env.bat [dev^|prod]
  echo.
  echo Current .env:
  findstr VITE_FIREBASE_PROJECT_ID .env
)
```

**Usage:**
```bash
switch-env.bat dev    # Switch to development
switch-env.bat prod   # Switch to production
switch-env.bat        # Show current
npm run dev           # Run dev server with current env
```

---

## 📊 Comparison of Options

| Aspect | Option 1: Separate Projects | Option 2: Collections | Option 3: Hybrid |
|--------|---------------------------|----------------------|-----------------|
| **Cost** | FREE ✓ | FREE ✓ | FREE ✓ |
| **Separation** | Complete | Partial | Good |
| **Complexity** | Medium | Low | Medium |
| **Recommended** | ✓✓✓ | ✓ | ✓✓ |
| **Scalability** | Excellent | Fair | Excellent |
| **Team Collaboration** | Best | Fair | Good |
| **Testing Isolation** | 100% | 90% | 95% |

---

## 🎯 Recommended Setup for You

**Use Option 1 + Option 3 Hybrid:**

```
Local Development:
├── npm run dev (uses emulator)      ← Test locally first
├── switch-env.bat dev              ← Test with real Dev Firebase
└── switch-env.bat prod             ← Final prod testing

Firebase Projects:
├── agrisahay-mechanic-app-dev      ← Safe testing
└── agrisahay-mechanic-app          ← Production (locked down)
```

**Workflow:**
```
1. Write feature code
   ↓
2. Test with local emulator (npm run dev:local)
   ↓
3. Test with Dev Firebase (switch-env.bat dev && npm run dev)
   ↓
4. Code review / verification
   ↓
5. Switch to Prod (switch-env.bat prod)
   ↓
6. Final test before deploy
   ↓
7. Deploy to production
```

---

## 🔒 Firestore Rules for Safety

**Production rules (read-only for clients):**
```firestore
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    // Only allow writes through Cloud Functions
    match /{document=**} {
      allow read: if request.auth != null;
      allow write: if false;  // Deny all writes
    }
  }
}
```

**Development rules (permissive for testing):**
```firestore
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    // Allow full read/write for testing
    match /{document=**} {
      allow read, write: if true;
    }
  }
}
```

---

## 📝 Implementation Checklist

- [ ] Create `agrisahay-mechanic-app-dev` Firebase project
- [ ] Set up Firestore in dev project
- [ ] Set up Authentication in dev project
- [ ] Copy dev Firebase credentials
- [ ] Create `.env.development` file
- [ ] Create `.env.production` file (backup current .env)
- [ ] Update `.gitignore` to ignore .env files
- [ ] Create `switch-env.bat` script
- [ ] Update `package.json` scripts for dev/prod
- [ ] Test: `switch-env.bat dev && npm run dev`
- [ ] Verify dev Firebase connects
- [ ] Test: `switch-env.bat prod && npm run dev`
- [ ] Verify prod Firebase connects
- [ ] Deploy dev Cloud Functions

---

## 🚀 After Setup

**Test safely:**
```bash
# Always start in dev
switch-env.bat dev
npm run dev

# When ready for production
switch-env.bat prod
npm run build
# Deploy
firebase deploy --project agrisahay-mechanic-app
```

**Never again:**
- ❌ Test features against production data
- ❌ Accidentally delete production records
- ❌ Break real user flows while testing

---

## 💡 Pro Tips

1. **Backup Firebase Data:**
   - Firestore → Export collection (before major changes)
   - Keep test data separate from real users

2. **Monitor Usage:**
   - Firebase Console → Usage tab
   - Both projects get 1GB free storage
   - 50k reads/20k writes per day (free tier)

3. **Seed Test Data:**
   - Create test users in dev Firebase
   - Use test phone numbers: `+1 (555) 0100-0199` range
   - Firebase accepts these without real SMS

4. **Local Emulator for Offline:**
   - Use emulator when internet is slow
   - `npm run dev:local` (requires Docker)
   - Faster feedback loop for quick changes

---

## ❓ FAQ

**Q: Will creating a second project cost money?**  
A: No! Both get free Spark tier (1GB storage, 50k reads/day, 20k writes/day)

**Q: Can I migrate data between projects?**  
A: Yes! Firestore Export/Import feature in Console

**Q: How do I test Cloud Functions?**  
A: Deploy to both projects: `firebase deploy --project agrisahay-mechanic-app-dev`

**Q: What about authentication data?**  
A: Separate for each project. Create test users in dev Firebase.

**Q: Can I see logs for each project separately?**  
A: Yes! Firebase Console → Logs → Filter by project

---

## 🎓 Summary

**Currently:** ⚠️ One project, testing against production (risky)

**After setup:** ✅ Separate dev & prod, safe testing, same free tier

**Time to implement:** 30 minutes  
**Cost:** FREE  
**Safety improvement:** 100x better

---

Need help setting this up? I can help you create the dev project and configure everything! 🚀
