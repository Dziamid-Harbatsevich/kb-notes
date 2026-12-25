---
title: "Highload в WordPress (Redis, autoload, HPOS) и Безопасность OWASP"
description: "WordPress способен выдерживать десятки тысяч запросов в секунду при условии грамотного кэширования, устранения узких мест в wpoptions и WP-Cron и соблюдения ста"
tags: ["cms", "wp"]
tracked_components: ["wordpress"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Highload в WordPress (Redis, `autoload`, HPOS) и Безопасность OWASP

WordPress способен выдерживать десятки тысяч запросов в секунду при условии грамотного кэширования, устранения узких мест в `wp_options` и `WP-Cron` и соблюдения стандартов безопасности.

---

## Уровни кэширования и оптимизация базы данных

### 1. Persistent Object Cache (Redis / Memcached)
* По умолчанию `WP_Object_Cache` хранит данные только в оперативной памяти **текущего PHP-запроса** и умирает после отправки ответа.
* Подключение drop-in плагина **`object-cache.php`** (например, *Redis Object Cache* или *Relay*) переносит кэш (`wp_cache_get` / `wp_cache_set`) в постоянный **Redis**, сохраняя результаты `WP_Query`, меню, опции и метаданные между запросами.
* **Transients API (`set_transient` / `get_transient`):**
  * Если в системе подключён Redis Object Cache, транзиенты автоматически хранятся в Redis (с нативным TTL) и **не пишутся в таблицу `wp_options`**. Без Redis транзиенты засоряют `wp_options` и требуют периодической очистки.

### 2. Ловушка `autoload` в таблице `wp_options`
* На **каждый** HTTP-запрос (даже к лёгкому AJAX или REST API) WordPress выполняет запрос `SELECT option_name, option_value FROM wp_options WHERE autoload = 'yes'` (в WP 6.6+ значения заменены на `'on'` / `'auto'`).
* Если плагины записали туда сотни килобайт сериализованных настроек или кэша, общий размер `autoload` вырастает до 5–10 МБ, вызывая деградацию TTFB и исчерпание памяти Redis/PHP на каждом хите.
* **Диагностика и решение:** Контролируйте суммарный размер автозагружаемых опций (норма **< 500–800 КБ**) через `wp option list --autoload=on` и отключайте `autoload` для редких опций (`update_option('heavy_data', $val, false)`).

### 3. Системный Cron вместо встроенного `WP-Cron`
* По умолчанию `wp-cron.php` запускается синхронным/неблокирующим HTTP-запросом при визите пользователя на сайт. На Highload это порождает гонки (`doing_wp_cron` блокировки) и отнимает воркеры PHP-FPM, а на сайтах с редким трафиком задачи выполняются с опозданием.
* **Решение:** Отключите встроенный триггер в `wp-config.php` (`define('DISABLE_WP_CRON', true);`) и повесьте запуск на системный `cron` / Kubernetes `CronJob` каждую минуту: `wp cron event run --due-now` (или используйте **Action Scheduler** для надёжных фоновых очередей).

### 4. WooCommerce HPOS (High-Performance Order Storage)
* Исторически WooCommerce хранил заказы в `wp_posts` (`post_type = 'shop_order'`) и `wp_postmeta`, что при 100 000+ заказов создавало десятки миллионов строк в `wp_postmeta` и блокировало таблицу при оформлении заказов.
* **HPOS** переносит заказы в выделенные нормализованные таблицы (`wc_orders`, `wc_order_addresses`, `wc_order_operational_data`) с правильными индексами, ускоряя создание заказов в 3–5 раз и снижая нагрузку на СУБД.

---

## Безопасность WordPress (OWASP и Защита периметра)

1. **Sanitization на входе — Escaping на выходе (Late Escaping):**
   * *Вход (Sanitization):* `sanitize_text_field()`, `sanitize_email()`, `absint()`, `wp_kses_post()` (очистка HTML по белому списку тегов).
   * *Выход (Escaping — строго в момент вывода в шаблон):* `esc_html()`, `esc_attr()`, `esc_url()`, `esc_js()`.
2. **Защита от CSRF через Nonces (`wp_nonce_field` / `check_admin_referer`):**
   * В WordPress *Nonce* (Number used once) — это привязанный к текущему пользователю (`user_id`), действию (`action`) и временному окну (24 часа, 2 тика по 12 часов) криптографический хеш. Всегда проверяйте его на сервере через `wp_verify_nonce()` или `check_ajax_referer()`.
3. **Hardening `wp-config.php` и Nginx в продакшене:**
   * `define('DISALLOW_FILE_EDIT', true);` — запрет редактирования PHP-файлов тем и плагинов из админки.
   * `define('DISALLOW_FILE_MODS', true);` — запрет установки/обновления плагинов на проде (все изменения только через Git и CI/CD!).
   * Блокировка `xmlrpc.php` на уровне Nginx (защита от брутфорса и DDoS-амплификации) и запрет исполнения `.php` файлов внутри директории `/wp-content/uploads/`.
