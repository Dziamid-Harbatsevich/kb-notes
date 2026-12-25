---
title: "Облачные топологии развёртывания и Cloudflare Edge DNS"
description: "Выбор топологии хостинга зависит от требований SLA, предсказуемости трафика и бюджета. Сравнение Managed Production и Zero-Cost Cloud для 3-уровневой системы."
tags: ["architecture", "blueprints"]
tracked_components: ["docker-engine", "redis", "php", "nextjs"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Облачные топологии развёртывания и Cloudflare Edge DNS

Выбор топологии хостинга зависит от требований SLA, предсказуемости трафика и бюджетных ограничений. Ниже приведены два законченных production-блюпринта для 3-уровневой экосистемы.

---

## Сравнение топологий: Managed Production против Zero-Cost Cloud

| Уровень | Вариант A: Managed Production (Высокий SLA) | Вариант B: Zero-Cost Cloud (MVP / Pet Project) |
| :--- | :--- | :--- |
| **1. Presentation (`app.com`)** | **Vercel Pro / CloudFront + ECS** (Global Edge CDN + ISR). | **Vercel Hobby Tier** (безлимитный трафик, статический SSG/ISR на Edge). |
| **2. Core API (`https://app.com`)** | **Laravel Forge + VPS (Hetzner / DigitalOcean / AWS)** с Nginx + PHP-FPM / Octane + Redis. | **Render / Railway Free Tier** (деплой по git-push + пинг каждые 14 минут через UptimeRobot на `/api/health`). |
| **3. Database (`MySQL 8.4`)** | **Managed RDS / DigitalOcean Managed DB** (автобэкапы, read replicas, ProxySQL). | **Aiven / TiDB Cloud Free Tier** (изолированный managed MySQL-инстанс на 1 GB поверх TLS). |
| **4. Headless CMS (`https://app.com`)** | **Выделенный или совмещённый Forge VPS** с Redis Object Cache. | **Oracle Cloud (OCI) Always-Free ARM Instance** (вычислительный узел Ampere A1 с Docker/LAMP). |

---

## Архитектурные компромиссы Zero-Cost топологии

1. **Борьба с холодным стартом (Cold-Start Mitigation):**
   * Бесплатные контейнерные рантаймы (такие как Render) усыпляют инстанс после 15 минут неактивности, что приводит к холодному старту длительностью 15–30 секунд на следующем запросе. Настройка внешнего HTTP-монитора (например, UptimeRobot) на вызов `GET /api/health` каждые 14 минут удерживает контейнер «тёплым».
2. **Синхронные против асинхронных очередей:**
   * Поскольку бесплатные веб-тарифы не гарантируют постоянную работу фоновых процессов 24/7 (`php artisan queue:work`), используйте `QUEUE_CONNECTION=sync` для лёгких задач или запускайте `php artisan queue:work --stop-when-empty` через внешние cron-задачи через Webhook по расписанию.
3. **Разделённое хранение данных (Decoupled Storage):**
   * Никогда не храните файлы данных MySQL внутри эфемерного бесплатного контейнера приложения — всегда подключайтесь по TLS к внешнему бесплатному тарифу БД (Aiven / TiDB Cloud), чтобы перезапуски контейнера не стирали состояние.

---

## Единая Edge-маршрутизация через Cloudflare DNS (Zero-Cost Glue)

Использование **Cloudflare (Free Tier)** в качестве авторитативного DNS-менеджера объединяет разрозненных хостинг-провайдеров под единым корневым доменом (`yourdomain.com`), обеспечивая бесплатные SSL/TLS-сертификаты и работу сессионных cookie Sanctum на общем корне.

*(Примечание: используйте зарегистрированный домен или современные поддомены для разработчиков, такие как `DuckDNS`, `js.org` или `is-a.dev`; устаревшие провайдеры вроде Freenom прекратили работу).*

### Матрица DNS-записей Cloudflare

```text
Type    Name    Target / Value                      Proxy Status        Purpose
─────────────────────────────────────────────────────────────────────────────────────────────────
CNAME   @       https://vercel-dns.com                Proxied (Orange)    Next.js Edge Frontend
CNAME   app     https://onrender.com       Proxied (Orange)    Laravel Transactional API
A       cms     <Oracle Cloud VPS Public IPv4>      DNS Only (Grey)     Headless WPGraphQL Origin
```

### Критические правила эксплуатации Cloudflare
* **Режим шифрования SSL/TLS (`Full (Strict)`):** всегда устанавливайте режим SSL/TLS в Cloudflare в положение **Full** или **Full (Strict)**, если upstream-серверы (Vercel, Render, Nginx с Let's Encrypt) уже терминируют HTTPS — использование режима *Flexible* вызывает бесконечные циклы редиректов `301` (`ERR_TOO_MANY_REDIRECTS`).
* **Режим DNS-Only (`Grey Cloud`) для `cms`:** отключение HTTP-прокси Cloudflare на поддомене CMS позволяет избежать лимитов таймаута на edge и ложных срабатываний WAF при выполнении крупных introspection-запросов `WPGraphQL`, когда Next.js забирает данные server-to-server.
