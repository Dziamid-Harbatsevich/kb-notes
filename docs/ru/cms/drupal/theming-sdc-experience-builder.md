---
title: "Фронтенд в Drupal: Twig, Render API, SDC и Experience Builder"
description: "Слой представления (Theming) в Drupal построен на декларативных Render Arrays (массивах рендеринга), шаблонизаторе Twig с автоэкранированием и современной компо"
tags: ["cms", "drupal"]
tracked_components: ["symfony", "php"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Фронтенд в Drupal: Twig, Render API, SDC и Experience Builder

Слой представления (Theming) в Drupal построен на декларативных **Render Arrays** (массивах рендеринга), шаблонизаторе **Twig** с автоэкранированием и современной компонентной архитектуре **Single Directory Components (SDC)**.

---

## Render API, Render Arrays и `#lazy_builder`

Контроллеры и блоки в Drupal возвращают не готовую HTML-строку, а вложенный ассоциативный массив (**Render Array**), который откладывает фактический рендеринг до самого конца цикла запроса, позволяя:
1. Модифицировать структуру через `hook_page_attachments()` / `preprocess`-функции.
2. Агрегировать метаданные кэширования (`#cache`: теги, контексты, `max-age`) снизу вверх по всему дереву элементов (Bubbleable Metadata).
3. Подключать JS/CSS ассеты точечно через `#attached => ['library' => ['my_shop/cart_widget']]`.

### Изоляция динамических блоков через `#lazy_builder`
Если на странице каталога, которая кэшируется для всех пользователей, есть персональный блок «Привет, Алексей (в корзине 3 товара)», его выносят в **`#lazy_builder`**:
```php
return [
    '#lazy_builder' => ['my_shop.user_greeting:renderGreeting', [$userId]],
    '#create_placeholder' => true, // Drupal заменит этот узел плейсхолдером, закэшировав остальную страницу!
];
```
* Плейсхолдер вычисляется в самый последний момент или досылается потоково через **BigPipe**, не ломая кэш всей остальной страницы.

---

## Single Directory Components (SDC — в ядре с Drupal 10.1+)

**SDC** — современный стандарт компонентной вёрстки в Drupal (аналог Storybook-компонентов), объединяющий все файлы UI-компонента в одной изолированной директории `components/product-card/`:

```text
themes/custom/shop_theme/components/product-card/
├── product-card.component.yml   # JSON Schema входных props и slots компонента
├── product-card.twig            # Шаблон разметки
├── product-card.css             # Стили (автоматически подключаются только при рендере компонента!)
└── product-card.js              # Скрипты компонента
```

* **Типизация пропсов (`product-card.component.yml`):** При включённом `twig.config: debug: true` Drupal в рантайме валидирует переданные в Twig переменные по JSON Schema (если передать строку вместо `integer`, выбросится понятное исключение).
* **Вызов в Twig:** `{% include 'shop_theme:product-card' with { title: node.label, price: 199 } %}` или через тег `{% embed %}` для заполнения слотов (`{% block badge %}...{% endblock %}`).

---

## Experience Builder (Drupal Starshot / Drupal 11)

**Experience Builder** — новое поколение визуального конструктора страниц в Drupal (пришедшее на смену старому *Layout Builder* и *Paragraphs* в рамках инициативы Drupal CMS / Starshot):
* Построен на базе **Single Directory Components (SDC)** и React-интерфейса для контент-редакторов.
* Позволяет маркетологам собирать страницы из строго типизированных SDC-компонентов без написания кода, сохраняя при этом чистую структурированную модель данных и полное версионирование через Configuration Management.
