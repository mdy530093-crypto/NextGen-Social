# NEXTGEN SOCIAL — Android ফোন থেকে সম্পূর্ণ সেটআপ ও APK তৈরি গাইড (বাংলায়)

এই গাইডটি অনুসরণ করে আপনি শুধুমাত্র আপনার Android স্মার্টফোন ব্যবহার করেই **NEXTGEN SOCIAL** প্রজেক্টটি পরিচালনা, ডাটাবেস সংযোগ এবং Android APK তৈরি করতে পারবেন।

---

## ১. অ্যাপটি সরাসরি Android ফোনে ইনস্টল (PWA হিসেবে)
সবচেয়ে দ্রুত উপায়:
1. Google Chrome ব্রাউজারে আপনার **NEXTGEN SOCIAL** লাইভ লিংকটি খুলুন।
2. উপরের ডানদিকের ৩ ডট মেনুতে ট্যাপ করুন।
3. **"Add to Home screen"** বা **"Install app"** এ ক্লিক করুন।
4. আপনার ফোনে **NextGen Social** আইকন সহ ফুল-স্ক্রিন অ্যাপ ইনস্টল হয়ে যাবে।

---

## ২. প্রোডাকশন ডাটাবেস (Supabase / PostgreSQL) সেটআপ
1. আপনার ফোনের ব্রাউজারে [supabase.com](https://supabase.com) এ যান এবং একটি ফ্রি অ্যাকাউন্ট খুলুন।
2. **New Project** এ ক্লিক করে একটি নাম দিন (যেমন `nextgen-social`) এবং শক্তিশালী ডাটাবেস পাসওয়ার্ড সেট করুন।
3. **SQL Editor** খুলুন -> **New Query** এ ক্লিক করুন।
4. এই প্রজেক্টের `supabase/schema.sql` ফাইলের সম্পূর্ণ SQL কোড কপি করে পেস্ট করুন এবং **Run** চাপুন।
5. সবগুলো টেবিল (`users`, `profiles`, `posts`, `messages`, `referrals`, `monetization_applications`, `advertisements`, `admin_audit_logs` ইত্যাদি) স্বয়ংক্রিয়ভাবে তৈরি হয়ে যাবে।

---

## ৩. নিরাপদ অ্যাডমিন অ্যাক্সেস সেটআপ
- **কখনোই** অ্যাপ কোডে অ্যাডমিন পাসওয়ার্ড হার্ডকোড করবেন না।
- সার্ভারের `.env` বা **Settings -> Secrets** এ নিচের মানগুলো দিন:
  - `ADMIN_EMAIL` = আপনার অনুমোদিত Gmail ঠিকানা
  - `ADMIN_PASSCODE` = শক্তিশালী অ্যাডমিন পাসওয়ার্ড
  - `SESSION_SECRET` = যেকোনো লম্বা র‍্যান্ডম সিক্রেট কী
- অ্যাপের উপরের সার্চ বারে **`ADMIN`** লিখে সার্চ করলেই অ্যাডমিন লগইন পর্দা খুলবে (লগইন ছাড়া কখনোই অ্যাডমিন প্যানেল খুলবে না)।

---

## ৪. Android APK বিল্ড করার ধাপ (Expo EAS / GitHub Cloud Build)
আপনার ফোনে বড় সফটওয়্যার ইনস্টল না করেও ক্লাউডে APK বানাতে পারবেন:

### পদ্ধতি A: Capacitor + GitHub Actions (সবচেয়ে সহজ)
1. প্রজেক্টটি GitHub এ পুশ করুন।
2. Android কনফিগারেশন:
   - **App Name:** `NextGen Social`
   - **Package Name:** `com.nextgensocial.app`
   - **Permissions:** `INTERNET`, `CAMERA`, `READ_MEDIA_IMAGES`, `READ_MEDIA_VIDEO`, `RECORD_AUDIO`, `POST_NOTIFICATIONS`
3. GitHub Actions অথবা [expo.dev](https://expo.dev) এ লগইন করুন।
4. Termux (Android) বা GitHub Codespaces এ রান করুন:
   ```bash
   npm install
   npm run build
   npx cap add android
   npx cap sync android
   ```
5. Release APK বিল্ড করতে:
   ```bash
   cd android
   ./gradlew assembleRelease
   ```
6. বিল্ড শেষ হলে `app-release.apk` ফাইলটি আপনার ফোনে ডাউনলোড করে ইনস্টল করুন (Unknown Sources অনুমতি দিন)।

### পদ্ধতি B: React Native Expo (EAS Build)
1. `eas.json` এ `android.buildType: "apk"` সেট করুন।
2. টার্মিনালে চালান:
   ```bash
   npm install -g eas-cli
   eas login
   eas build -p android --profile preview
   ```
3. Expo ক্লাউড সার্ভার থেকে সরাসরি APK ডাউনলোড লিংক পাবেন।

---

## ৫. গুরুত্বপূর্ণ নিরাপত্তা টিপস
- ব্যবহারকারীর পাসওয়ার্ড সবসময় **scrypt / bcrypt** দিয়ে হ্যাশ করা হয়।
- **Push Notifications** চালু করতে [Firebase Cloud Messaging (FCM)](https://console.firebase.google.com) থেকে `google-services.json` নিয়ে আপনার Android প্রজেক্টের `android/app/` ফোল্ডারে রাখুন।
- কখনোই ভুয়া রেফারেল, ভুয়া অ্যাড ভিউ বা ভুয়া ইনকাম তৈরি করবেন না—মনিটাইজেশন ও রেফারেল রিওয়ার্ড সবসময় অ্যাডমিন যাচাই করে অনুমোদন করুন।

---

## ৬. নতুন যুক্ত করা অ্যাডভান্সড ফিচারসমূহ
- **এক পোস্ট একবারই:** প্রতিটি পোস্টে ইউনিক রিকোয়েস্ট আইডি ও ডুপ্লিকেট প্রোটেকশন যুক্ত করা হয়েছে।
- **স্টোরি মিউজিক ও প্রাইভেসি:** বিল্ট-ইন মিউজিক লাইব্রেরি বা কাস্টম অডিও আপলোড, `Public / Friends / Private` প্রাইভেসি, এবং স্টোরি মালিকের জন্য শুধু ভিউ/রিয়্যাকশন সংখ্যা (কোনো রিপ্লাই বা লাইক বাটন নেই)। রিপ্লাই সরাসরি মেসেঞ্জারে যাবে।
- **Paid Post Boost (বিকাশ / নগদ):** পোস্টের নিচে **Boost Post** অপশন, `01930230434` অ্যাডমিন পেমেন্ট নম্বর, ইউনিক Transaction ID যাচাই, এবং অ্যাডমিন অনুমোদনের পর **Sponsored** ব্যাজ।
- **মেসেঞ্জার ও কলিং:** অ্যাক্টিভিটি স্ট্যাটাস, ভয়েস মেসেজ রেকর্ডিং, মাল্টি-অ্যাডমিন গ্রুপ চ্যাট, এবং WebRTC ভয়েস/ভিডিও কল।
- **App Customization (Super Admin):** অ্যাডমিন ড্যাশবোর্ড থেকে অ্যাপের নাম, লোগো, আইকন, রঙ, মেইনটেনেন্স মোড এবং ফিচার টগল পরিবর্তন করা যাবে।
- **ইউনিক প্রোফাইল লিংক:** প্রতিটি ব্যবহারকারীর জন্য `/@username` লিংক ও সার্চেবল ফলোয়ার/ফ্রেন্ড তালিকা।

---

## ৭. অ্যাডভান্সড মেসেঞ্জার অডিও, মাইক্রোফোন ও কলিং সেটআপ (Android)

### ক) প্রয়োজনীয় `AndroidManifest.xml` পারমিশন
`android/app/src/main/AndroidManifest.xml` ফাইলে নিচের পারমিশনগুলো অবশ্যই যোগ করুন:
```xml
<uses-permission android:name="android.permission.INTERNET" />
<uses-permission android:name="android.permission.RECORD_AUDIO" />
<uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />
<uses-permission android:name="android.permission.BLUETOOTH_CONNECT" />
<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
<uses-permission android:name="android.permission.VIBRATE" />
```
- **Runtime Permission:** প্রথমবার ভয়েস মেসেজ রেকর্ড বা কল শুরু করার সময় অ্যাপ মাইক্রোফোন অনুমতি চাইবে। ব্যবহারকারী Deny করলে অ্যাপ সেটিংস থেকে **Microphone** চালু করার নির্দেশনা দেখাবে; অনুমতি ছাড়া রেকর্ডিং বা কলিং চালু হবে না।
- Android 12+ ডিভাইসে Bluetooth হেডসেট ব্যবহারের জন্য `BLUETOOTH_CONNECT` runtime permission নিন।

### খ) ব্যাকগ্রাউন্ড ও লক-স্ক্রিনে ইনকামিং কল (গুরুত্বপূর্ণ বাস্তবতা)
- শুধুমাত্র WebSocket বা Supabase Realtime ব্যবহার করে **অ্যাপ বন্ধ/কিলড (Killed) বা ডিপ-স্লিপ অবস্থায় থাকা Android ফোনে ইনকামিং কল রিং করানো নির্ভরযোগ্যভাবে সম্ভব নয়**।
- আসল প্রোডাকশন Android অ্যাপে ব্যাকগ্রাউন্ড কল রিং করাতে নিচের দুটি জিনিস বাধ্যতামূলক:
  1. **Firebase Cloud Messaging (FCM)** হাই-প্রায়োরিটি (`priority: "high"`) ডেটা নোটিফিকেশন এবং সার্ভারে `FCM_SERVER_KEY` কনফিগার করা।
  2. **Android High-Importance Notification Channel** (`IMPORTANCE_MAX` / `fullScreenIntent`) এবং নেটিভ **ConnectionService / TelecomManager** ইন্টিগ্রেশন।
- ব্যবহারকারীর ফোনের **Battery Optimization** ("Unrestricted") এবং **Do Not Disturb (DND)** সেটিংসও ইনকামিং কলের রিংটোন ও ভাইব্রেশনে প্রভাব ফেলে।
- ওয়েব/ব্রাউজার অ্যাপ ফোরগ্রাউন্ডে বা খোলা ট্যাবে থাকলে রিয়েল-টাইম WebSocket + রিংটোন + ভাইব্রেশন + ব্রাউজার নোটিফিকেশন সাথে সাথে কাজ করে; প্রাপক অফলাইন থাকলে ভুয়া কল দেখানো হয় না এবং সরাসরি `Missed Call` হিস্ট্রি ও নোটিফিকেশন তৈরি হয়।

### গ) TURN সার্ভার কনফিগারেশন (মোবাইল ডেটা / Wi-Fi NAT পারাপারের জন্য)
ভিন্ন নেটওয়ার্কে (যেমন 4G/5G মোবাইল ডেটা ও রাউটার Wi-Fi) WebRTC ভয়েস/ভিডিও কল স্থিতিশীল রাখতে STUN-এর পাশাপাশি একটি **TURN সার্ভার** (যেমন **Coturn** বা **Metered.ca**) ব্যবহার করুন। সার্ভারের `.env` বা **Settings → Secrets** এ নিচের মানগুলো সেট করুন:
```env
TURN_URL=turn:your-turn-server.example.com:3478
TURN_USERNAME=your_turn_username
TURN_CREDENTIAL=your_turn_password
```
এই মানগুলো সেট করলেই `/api/calls/rtc-config` স্বয়ংক্রিয়ভাবে ব্রাউজার ও Android অ্যাপকে নিরাপদভাবে TURN সার্ভার সরবরাহ করবে।

### ঘ) দুইটি Android ফোনে এন্ড-টু-এন্ড টেস্টিং চেকলিস্ট (১৮টি ধাপ)
1. **Phone A** ও **Phone B** তে দুটি ভিন্ন অ্যাকাউন্ট দিয়ে লগইন করুন।
2. প্রথমবার মাইক্রোফোন বাটনে চাপ দিয়ে runtime **Allow** অনুমতি দিন।
3. **Permission Denied** অবস্থায় মাইক্রোফোন চেপে Settings নির্দেশনা ও Retry বাটন যাচাই করুন।
4. ভয়েস মেসেজ **Start → Pause → Resume → Stop** করুন এবং লাইভ টাইমার ও ওয়েভফর্ম দেখুন।
5. পাঠানোর আগে **Playback Preview** শুনে **Delete Before Sending** কাজ করছে কি না পরীক্ষা করুন।
6. নতুন ভয়েস মেসেজ রেকর্ড করে **Send** করুন এবং **Phone B** তে রিয়েল-টাইমে আসছে কি না দেখুন।
7. **Phone B** তে ভয়েস মেসেজ **Play, Pause, Resume** ও ওয়েভফর্মে **Seek** পরীক্ষা করুন।
8. একসাথে দুটি ভয়েস মেসেজ চালালে আগেরটি স্বয়ংক্রিয়ভাবে বন্ধ হচ্ছে কি না নিশ্চিত করুন।
9. চ্যাট-বহির্ভূত অন্য কোনো অ্যাকাউন্ট দিয়ে ভয়েস অডিও URL খুলে **403 Blocked** হচ্ছে কি না পরীক্ষা করুন।
10. **Phone A** থেকে **Phone B** তে **Voice Call** দিন—রিংটোন, ভাইব্রেশন ও আউটগোয়িং রিংব্যাক যাচাই করুন।
11. **Phone B** তে **Accept** করে উভয় দিকে স্পষ্ট অডিও ও লাইভ **Call Timer** যাচাই করুন।
12. কল চলাকালীন **Mute/Unmute**, **Speaker/Earpiece** টগল ও **Bluetooth** ডিভাইস সিলেক্টর পরীক্ষা করুন।
13. **Reject**, **Cancel** ও **End Call** বাটন ঠিকমতো কল শেষ করছে কি না দেখুন।
14. **Phone B** অফলাইন/নেট বন্ধ রেখে কল করে `Unavailable` বার্তা ও **Missed Call** নোটিফিকেশন যাচাই করুন।
15. কল চলাকালীন Wi-Fi থেকে Mobile Data সুইচ করে `Reconnecting` (`restartIce`) পুনরুদ্ধার পরীক্ষা করুন।
16. **Messenger Settings** এ রিংটোন বদলে **Test**, Volume স্লাইডার, Vibration, Notification Chime ও Call Privacy (`Nobody`/`Friends`/`Everyone`) যাচাই করুন।
17. **Blocked Contacts** এ কাউকে ব্লক করে কল ও ভয়েস মেসেজ বন্ধ হওয়া এবং পরে Unblock করে পুনরায় চালু হওয়া যাচাই করুন।
18. **Calls History** ট্যাবে Incoming/Outgoing/Missed আইকন, সময়, তারিখ ও **Call Again** বাটন কাজ করছে কি না পরীক্ষা করুন।

