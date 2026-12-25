---
title: "Mobile Development with JS/TS: Expo (React Native), Capacitor, and PWA"
description: "Comparing Expo (React Native New Architecture: JSI, Fabric, TurboModules, EAS), Capacitor WebView wrappers, and Progressive Web Apps (PWA) for iOS and Android."
tags: ["js", "ts", "frameworks-mobile"]
tracked_components: ["nodejs"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Mobile Development with JS/TS: Expo (React Native), Capacitor, and PWA

With a web engineering background (React/Vue/Angular), teams build iOS and Android mobile applications using three primary approaches, each with distinct architectural trade-offs and use cases.

---

## Approach Comparison: Expo (React Native) vs Capacitor vs PWA

| Dimension | Expo (React Native) | Capacitor (Ionic) | PWA (Progressive Web App) |
| :--- | :--- | :--- | :--- |
| **UI Rendering Layer** | **Native OS UI components** (`UIView` on iOS, `android.view` on Android). | Web application hosted inside a native **WebView** (WKWebView / Android System WebView). | Standard mobile browser with a **Service Worker** and Web App Manifest. |
| **Performance & Animations** | Near-native (60–120 FPS; UI-thread animations via Reanimated). | Bounded by WebView throughput (great for forms/CRMs, weaker for complex 60 FPS gestures). | Constrained by browser sandbox (especially iOS Safari). |
| **Web Code Reuse** | Shares business logic, stores (MobX/Zustand), and API clients, but **UI markup must be rewritten** (`<View>`, `<Text>`). | **Up to 95–100% reuse** of an existing React/Vue/Angular web codebase. | 100% single shared codebase with the web app. |
| **Native APIs & App Stores** | Full native API access (camera, Bluetooth, Push, biometrics) + App Store / Google Play distribution. | Full native API access via native plugins + App Store / Google Play distribution. | Restricted Web APIs (no background Bluetooth, strict iOS quotas); installed outside app stores. |

---

## Expo and React Native New Architecture (JSI, Fabric, TurboModules)

**[Expo](https://expo.dev)** is the industry standard for React Native development (the officially recommended framework by the React Native core team):
* **New Architecture (JSI Replacing the Legacy JSON Bridge):**
  * In legacy React Native, communication between the JS thread and native code (Swift/Kotlin) passed through asynchronous JSON serialization over a Bridge, creating bottlenecks during fast scrolling and gestures.
  * The **New Architecture** introduces **JSI (JavaScript Interface)**—a C++ layer allowing JS to hold direct host-object references to C++/native instances and invoke methods synchronously without JSON serialization—paired with the **Fabric** renderer supporting React concurrent rendering.
* **Production Workflow Tooling in Expo:**
  * **CNG (Continuous Native Generation):** Generates `ios/` and `android/` native directories on demand from `app.json` and Config Plugins (`npx expo prebuild`), eliminating manual Xcode/Gradle edits across SDK upgrades.
  * **EAS Build & EAS Update (OTA):** Cloud binary builds and **Over-The-Air (OTA)** JS bundle and asset updates pushed directly to devices without waiting for App Store review (permitted under Apple guidelines when native binary code remains unchanged).

---

## Capacitor: Wrapping a Web SPA into a Native App

**[Capacitor](https://capacitorjs.com)** (the modern successor to Apache Cordova from the Ionic team) packages an existing web bundle (Vite / React / Vue / Angular) inside a native iOS/Android shell:
* **When to Choose Capacitor:** When you already maintain a complex web product (customer portal, B2B dashboard, e-commerce storefront) and need to ship mobile apps quickly with native Push notifications (FCM/APNs), FaceID/TouchID, camera, geolocation, or in-app payments without hiring a separate mobile engineering team.
* **Custom Native Plugins:** Whenever an off-the-shelf plugin is missing, bridging JS (`Capacitor.Plugins`) to native Swift or Kotlin takes only a few dozen lines of code.
