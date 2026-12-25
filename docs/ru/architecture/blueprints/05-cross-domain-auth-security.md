---
title: "Кросс-доменная аутентификация и безопасность периметра"
description: "Защита слабосвязанной архитектуры, где UI (app.com), транзакционный API и CMS работают на разных поддоменах, требует согласования политик cookie, CSRF и CSP."
tags: ["architecture", "blueprints"]
tracked_components: ["docker-engine", "php", "nextjs"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Кросс-доменная аутентификация и безопасность периметра

Защита слабосвязанной архитектуры, в которой презентационный UI (`app.com`), транзакционный API (`https://app.com`) и CMS (`https://app.com`) работают на отдельных поддоменах, требует согласования политик браузерных cookie, CSRF-защиты и edge-заголовков безопасности.

---

## Топология cookie на общем корневом домене (Laravel Sanctum)

Хранение JWT в `localStorage` делает пользовательские сессии уязвимыми для любой Cross-Site Scripting (XSS) атаки на странице. Размещение всех сервисов под единым корневым доменом (`*.app.com`) позволяет **Laravel Sanctum** бесшовно использовать зашифрованные сессионные cookie с флагами **`HttpOnly`**, **`Secure`** и **`SameSite=Lax`** между поддоменами.

### Конфигурация окружения Laravel (`backend-api/.env`)
```dotenv
APP_URL=http://app.test
FRONTEND_URL=http://app.test

# Scopes the session cookie to the parent domain (.app.test) so both app.test and api.app.test share it
SESSION_DOMAIN=.app.test
SESSION_SECURE_COOKIE=true
SESSION_SAME_SITE=lax

# Whitelists stateful SPA origins for Sanctum cookie authentication
SANCTUM_STATEFUL_DOMAINS=app.test,localhost:3000

# Authorizes cross-origin browser requests with credentials
CORS_ALLOWED_ORIGINS=http://app.test
```

### Поток рукопожатия (Handshake) для SPA-аутентификации
1. **Инициализация CSRF:** перед отправкой учётных данных клиент Next.js вызывает `GET https://app.com` с параметром `credentials: 'include'`. Laravel устанавливает зашифрованную cookie `XSRF-TOKEN` с областью действия `.app.com`.
2. **Мутация входа (Login Mutation):** Next.js отправляет `POST https://app.com` с `credentials: 'include'` и прикрепляет расшифрованный заголовок `X-XSRF-TOKEN`.
3. **Аутентифицированные запросы:** Laravel проверяет CSRF-токен, выдаёт `HttpOnly` cookie `laravel_session` и автоматически аутентифицирует все последующие вызовы API без раскрытия токенов в JavaScript.

---

## Эшелонированная защита периметра (Defense-in-Depth)

| Уровень | Мера безопасности | Правило реализации |
| :--- | :--- | :--- |
| **Browser Edge (Next.js / Cloudflare)** | **Content Security Policy (CSP)** | Применяйте строгие политики `default-src 'self'`, `script-src` с криптографическими nonces и `connect-src 'self' https://app.com` для нейтрализации XSS-нагрузок. |
| **Reverse Proxy (Nginx / Cloudflare)** | **Trusted Proxies и заголовки** | Настраивайте middleware `TrustProxies` в Laravel строго со списками CIDR-диапазонов Cloudflare/Nginx (никогда `*`), чтобы предотвратить подмену `X-Forwarded-For` и Host Header Injection. |
| **Периметр CMS (`https://app.com`)** | **Endpoint Hardening** | Блокируйте `/xmlrpc.php` и перебор пользователей через `/wp-json/wp/v2/users` на уровне edge; включайте `DISALLOW_FILE_EDIT` и `DISALLOW_FILE_MODS` в production. |
| **Server-to-Server (Next.js BFF / Laravel)** | **Защита от SSRF** | При обработке внешних Webhook-запросов или медиа-URL проверяйте разрешённые IP-адреса на отсутствие попадания в приватные/loopback/link-local диапазоны (`127.0.0.0/8`, `10.0.0.0/8`, `169.254.169.254`). |
