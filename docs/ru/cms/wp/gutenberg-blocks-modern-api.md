---
title: "Современный Gutenberg: block.json, Block Bindings, Interactivity и Abilities API"
description: "Современный WordPress (ветки 6.7–6.9+) ушёл далеко от классических PHP-шаблонов и jQuery: фундаментом фронтенда и редактора стали декларативные блоки, связывани"
tags: ["cms", "wp"]
tracked_components: ["wordpress"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Современный Gutenberg: `block.json`, Block Bindings, Interactivity и Abilities API

Современный WordPress (ветки 6.7–6.9+) ушёл далеко от классических PHP-шаблонов и jQuery: фундаментом фронтенда и редактора стали декларативные блоки, связывание данных без написания React-кода и лёгкая реактивность на клиенте.

---

## Архитектура блоков Gutenberg: Static vs Dynamic и `block.json`

1. **Метаданные в `block.json`:**
   * Единый манифест блока (имя `my-plugin/product-card`, атрибуты, пути к скриптам/стилям `editorScript`, `viewScriptModule`, `render`).
   * Позволяет WordPress лениво загружать CSS и JS блока **только на тех страницах, где этот блок реально присутствует** (критично для Core Web Vitals).
2. **Статические блоки (`save()` в JS) vs Динамические блоки (`render.php`):**
   * *Статический блок:* Сериализует готовую HTML-разметку прямо в поле `post_content` в БД. *Минус:* при изменении вёрстки старые посты выдают ошибку валидации блока в редакторе (требуется писать `deprecated` миграции).
   * *Динамический блок (SSR):* В `post_content` сохраняется только комментарий с JSON-атрибутами (`<!-- wp:my-plugin/price {"id":42} /-->`), а актуальный HTML генерируется на лету в `render.php` (идеально для цен, остатков, списков свежих записей и виджетов).

---

## Block Bindings API: подключение метаполей без написания React

**Block Bindings API** (введён в WP 6.5 и расширен в 6.7+) позволяет привязать атрибуты стандартных блоков ядра (Заголовок, Абзац, Изображение, Кнопка) напрямую к источникам данных (полям `post_meta` или кастомным PHP-коллбэкам) **без создания кастомного React-блока**:

```php no-verify
// Регистрация кастомного источника данных для Block Bindings
add_action('init', static function (): void {
    register_block_bindings_source('shop/product-data', [
        'label'              => 'Данные товара',
        'get_value_callback' => static function (array $sourceArgs, \WP_Block $blockInstance): ?string {
            postId = blockInstance->context['postId'] ?? get_the_ID();
            if (($sourceArgs['key'] ?? '') === 'formatted_price') {
                $price = (int) get_post_meta($postId, '_price_minor', true);
                return number_format($price / 100, 2, '.', ' ') . ' BYN';
            }
            return null;
        },
        'uses_context' => ['postId'],
    ]);
});
```
* В разметке блока это выглядит как декларативная привязка (`"metadata":{"bindings":{"content":{"source":"shop/product-data","args":{"key":"formatted_price"}}}}`), сохраняя чистый UI стандартного редактора для контент-менеджеров.

---

## Interactivity API: реактивный фронтенд без тяжёлых SPA-бандлов

**Interactivity API** — официальный лёгкий реактивный фреймворк ядра WordPress (построен на базе **Preact Signals**, весит ~10 КБ), заменивший jQuery для интерактивных элементов на фронтенде (мини-корзина, живой поиск, табы, лайки, пагинация без перезагрузки страницы):

* Использует декларативные HTML-директивы `data-wp-*` (вдохновлённые Alpine.js / Vue):
  * `data-wp-interactive="shop/cart"` — привязывает DOM-узел к стору пространства имён.
  * `data-wp-context='{"productId": 42, "inCart": false}'` — локальное состояние конкретного экземпляра блока.
  * `data-wp-on--click="actions.toggleCart"` — обработчик события.
  * `data-wp-text="state.itemsCount"` / `data-wp-bind--disabled="state.isLoading"` — реактивное обновление текста и атрибутов.
* **Преимущество для SSR:** Начальное состояние (`wp_interactivity_state()`) рендерится прямо в PHP на сервере, обеспечивая мгновенный первый кадр без скачков вёрстки (CLS = 0) и полную совместимость с серверным HTML.

---

## Abilities API и интеграция WordPress с AI-агентами (WP 6.9+)

В современных версиях WordPress (6.9+) развивается **Abilities API** — стандартизированный реестр возможностей сайта (`wp_register_ability()`), который описывает доступные действия плагинов и ядра с помощью JSON Schema для входных и выходных параметров и проверок прав (`permission_callback`).

* **Зачем это нужно на практике:** Зарегистрированные Abilities автоматически экспонируются в REST API и через официальный адаптер **MCP (Model Context Protocol)**, позволяя внешним AI-агентам (Claude, OpenAI, внутренним LLM-воркерам) безопасно обнаруживать и вызывать разрешённые действия в WordPress (создание черновиков, поиск по каталогу, управление заказами) со строгим соблюдением ролевой модели пользователей.
