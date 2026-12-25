---
title: "Enterprise CMS: WordPress и Drupal (Архитектура и Highload)"
description: "База знаний по двум ведущим PHP CMS для собеседований уровня Senior FullStack / Backend Engineer: современный WordPress (6.7–6.9+) и Drupal (10 / 11) на ядре Sy"
tags: ["cms"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Enterprise CMS: WordPress и Drupal (Архитектура и Highload)

База знаний по двум ведущим PHP CMS для собеседований уровня **Senior FullStack / Backend Engineer**: современный **WordPress (6.7–6.9+)** и **Drupal (10 / 11)** на ядре Symfony.

---

## Архитектурное сравнение: WordPress vs Drupal

На собеседованиях часто просят сравнить эти две системы и обосновать выбор под конкретную бизнес-задачу:

| Критерий | WordPress (6.7–6.9+) | Drupal (10 / 11) |
| :--- | :--- | :--- |
| **Архитектурный фундамент** | Событийно-ориентированное процедурно-объектное ядро (**Hooks**: Actions & Filters). | Строгая ООП-архитектура поверх компонентов **Symfony** (`HttpKernel`, DI-контейнер, EventDispatcher, Twig). |
| **Модель данных** | EAV-подобная схема (`wp_posts` + `wp_postmeta`), таксономии (`wp_terms`) + кастомные таблицы для Highload (например, WooCommerce HPOS). | Типизированная **Entity API** (`ContentEntity` vs `ConfigEntity`), нормализованные таблицы на каждое поле (`field_data_*`), мощный конструктор выборок **Views**. |
| **Управление конфигурацией** | Хранится в БД (`wp_options` с флагом `autoload`), миграция через код, WP-CLI или ACF JSON. | **Configuration Management Initiative (CMI)** — вся конфигурация выгружается в YAML-файлы в Git (`drush cex` / `drush cim`). |
| **Кэширование** | Page Cache (Nginx/Varnish) + Persistent Object Cache (**Redis / Memcached**) + Transients API. | Гранулярный **Cache API** из коробки (**Cache Tags**, **Cache Contexts**, `max-age`), **Dynamic Page Cache** и **BigPipe**. |
| **Фронтенд и Редактор** | **Gutenberg (Block Editor)** на React, **Block Bindings API**, **Interactivity API** (реактивность на фронте). | **Twig**, **Single Directory Components (SDC)**, **Experience Builder**, мощный Headless (`JSON:API` из ядра). |
| **Когда выбирать** | Контент-проекты, медиа, маркетинг, быстрый запуск e-commerce (WooCommerce), кастомные Headless-порталы. | Сложные корпоративные порталы, госсектор, мультисайтовые экосистемы со сложной ролевой моделью и структурированными данными. |

---

## Навигация по веткам

* **[Ветка WordPress (`./wp/`)](./wp/index.md)** — ядро, хуки, оптимизация `$wpdb` и `wp_postmeta`, современный Gutenberg (Interactivity & Block Bindings API), WooCommerce HPOS, безопасность, Bedrock/WP-CLI и каверзные вопросы.
* **[Ветка Drupal (`./drupal/`)](./drupal/index.md)** — интеграция с Symfony, OOP Hooks (Drupal 11), Plugin API, Entity/Field API, Single Directory Components (SDC), Cache Tags/Contexts, BigPipe, Drupal Recipes и каверзные вопросы.
