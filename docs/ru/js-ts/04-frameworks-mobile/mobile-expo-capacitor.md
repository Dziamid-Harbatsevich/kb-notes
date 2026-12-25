---
title: "Мобильная разработка на JS/TS: Expo (React Native), Capacitor и PWA"
description: "При наличии опыта в веб-стеке (React/Vue/Angular) мобильные приложения для iOS и Android создают тремя основными способами, каждый из которых имеет чёткую облас"
tags: ["js", "ts", "frameworks-mobile"]
tracked_components: ["nodejs"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Мобильная разработка на JS/TS: Expo (React Native), Capacitor и PWA

При наличии опыта в веб-стеке (React/Vue/Angular) мобильные приложения для iOS и Android создают тремя основными способами, каждый из которых имеет чёткую область применения и архитектурные компромиссы.

---

## Сравнение подходов: Expo (React Native) vs Capacitor vs PWA

| Критерий | Expo (React Native) | Capacitor (Ionic) | PWA (Progressive Web App) |
| :--- | :--- | :--- | :--- |
| **Как рендерится UI** | **Нативные UI-компоненты ОС** (`UIView` в iOS, `android.view` в Android). | Веб-приложение внутри нативного **WebView** (WKWebView / Android System WebView). | Обычный браузер с **Service Worker** и Web App Manifest. |
| **Производительность и анимации** | Близка к нативной (60–120 FPS, анимации на UI-потоке через Reanimated). | Зависит от скорости WebView (отлично для форм/CRM, хуже для сложных 60 FPS жестов). | Ограничена браузером (особенно в iOS Safari). |
| **Переиспользование веб-кода** | Переиспользуется бизнес-логика, сторы (MobX/Zustand) и запросы, но **вёрстка пишется заново** (`<View>`, `<Text>`). | **До 95–100% переиспользования** существующего React/Vue/Angular веб-приложения. | 100% единая кодовая база с веб-версией. |
| **Доступ к нативным API и Сторам** | Полный доступ (камера, Bluetooth, Push, биометрия) + публикация в App Store / Google Play. | Полный доступ через нативные плагины + публикация в App Store / Google Play. | Ограниченный Web API (нет фонового Bluetooth, строгие лимиты iOS); установка мимо сторов. |

---

## Expo и React Native New Architecture (JSI, Fabric, TurboModules)

**[Expo](https://expo.dev)** — стандарт индустрии для разработки на React Native (официально рекомендованный фреймворк командой React Native):
* **New Architecture (JSI вместо старого JSON Bridge):**
  * В старой архитектуре React Native общение между JS-потоком и нативным кодом (Swift/Kotlin) шло через асинхронную сериализацию в JSON по «мосту» (Bridge), что создавало узкое место при скролле и жестах.
  * В **New Architecture** используется **JSI (JavaScript Interface)** — слой на C++, позволяющий JS напрямую держать ссылки на C++/нативные объекты и вызывать методы синхронно без JSON-сериализации, а новый рендерер **Fabric** поддерживает конкурентный рендеринг React.
* **Инструменты продакшн-цикла в Expo:**
  * **CNG (Continuous Native Generation):** Папки `ios/` и `android/` генерируются автоматически из `app.json` / Config Plugins (`npx expo prebuild`), избавляя от ручной правки Xcode/Gradle файлов при обновлении SDK.
  * **EAS Build & EAS Update (OTA):** Облачная сборка бинарников и **Over-The-Air (OTA)** обновления JS-бандла и ассетов напрямую на устройства пользователей в обход долгой модерации App Store (разрешено правилами Apple, если не меняется нативный код).

---

## Capacitor: превращение SPA в нативное приложение

**[Capacitor](https://capacitorjs.com)** (современный преемник Apache Cordova от команды Ionic) оборачивает готовый веб-бандл (Vite / React / Vue / Angular) в нативный контейнер iOS/Android:
* **Когда выбирать Capacitor:** Когда уже есть готовый сложный веб-продукт (личный кабинет, B2B-портал, e-commerce) и нужно быстро выпустить мобильное приложение с доступом к нативным Push-уведомлениям (FCM/APNs), FaceID/TouchID, камере, геолокации или оплате без найма отдельной мобильной команды.
* **Собственные плагины:** Если не хватает готового плагина, мост между JS (`Capacitor.Plugins`) и нативным Swift / Kotlin пишется за пару десятков строк кода.
