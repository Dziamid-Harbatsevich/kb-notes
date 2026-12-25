---
title: "Entity API, Field API, EntityQuery и Views под капотом"
description: "Вся модель данных в Drupal построена вокруг типизированного Entity API и Typed Data API, обеспечивающих единый интерфейс для хранения, валидации, контроля прав "
tags: ["cms", "drupal"]
tracked_components: ["symfony", "php"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Entity API, Field API, EntityQuery и Views под капотом

Вся модель данных в Drupal построена вокруг типизированного **Entity API** и **Typed Data API**, обеспечивающих единый интерфейс для хранения, валидации, контроля прав доступа и экспорта в REST / JSON:API.

---

## Content Entities vs Config Entities

| Критерий | Content Entities (`ContentEntityBase`) | Config Entities (`ConfigEntityBase`) |
| :--- | :--- | :--- |
| **Назначение** | Пользовательские и бизнес-данные (статьи `Node`, пользователи `User`, термины таксономии `Term`, медиа `Media`, заказы). | Настройки структуры и поведения сайта (типы материалов `NodeType`, роли `Role`, представления `View`, форматы изображений). |
| **Где хранятся** | В реляционных таблицах БД (`node`, `node_field_data`, `node__field_price`) с поддержкой ревизий и переводов. | В таблице `config` в БД и **выгружаются в YAML-файлы в Git** (`drush cex`). |
| **Поля (Field API)** | Поддерживают добавление кастомных полей через UI или код (`field_*`). | Имеют фиксированную схему свойств, описанную в `*.schema.yml`. |
| **Идентификаторы** | Автоинкрементный `int` ID + `UUID`. | Машинное имя (`string` ID, например `article`). |

---

## Field API, Базовые поля и Ревизии (Revisions)

* **Base Fields vs Configurable Fields:**
  * *Base Fields* определяются в коде сущности (`baseFieldDefinitions()`) и хранятся в основной таблице `node_field_data` (например, `title`, `status`, `created`, `uid`).
  * *Configurable Fields* (добавляемые через админку или конфиг) создают **по две отдельные таблицы в БД на каждое поле**: `node__field_price` (актуальные значения) и `node_revision__field_price` (история всех ревизий!).
* **Typed Data API (Работа со значениями полей в коде):**
  * Каждое поле сущности — это список объектов `FieldItemListInterface`, где каждый элемент реализует `FieldItemInterface`:
    ```php
    // Чтение значения поля
    $price = (float) $node->get('field_price')->value;
    // Получение связанной сущности (Entity Reference) без ручного load()
    $categoryTerm = $node->get('field_category')->entity;

    // Изменение и сохранение
    $node->set('field_price', 199.90);
    $node->save();
    ```

---

## `EntityQuery` и КРИТИЧЕСКАЯ ловушка `accessCheck()`

Для выборки идентификаторов сущностей используется `EntityQuery` (не пишем сырой SQL к таблицам полей, чтобы не ломать поддержку переводов, ревизий и прав доступа):

```php
$storage = $this->entityTypeManager->getStorage('node');

// Начиная с Drupal 10, вызов ->accessCheck(true|false) ОБЯЗАТЕЛЕН (иначе выбросится исключение)!
$nids = $storage->getQuery()
    ->accessCheck(true) // Проверять права доступа текущего пользователя (node_access grants)!
    ->condition('type', 'product')
    ->condition('status', 1)
    ->condition('field_price', 100, '>=')
    ->sort('created', 'DESC')
    ->range(0, 20)
    ->execute();

// Пакетная загрузка сущностей одним запросом (избегаем N+1!)
$nodes = $storage->loadMultiple($nids);
```

* **Ловушка `accessCheck(true)` в Cron / QueueWorker:** Фоновые воркеры очередей и консольные команды по умолчанию запускаются от имени анонимного пользователя (`uid = 0`). Если в воркере написать `->accessCheck(true)`, выборка не вернёт неопубликованные или закрытые сущности! В системных фоновых процессах явно указывайте `->accessCheck(false)`.

---

## Views под капотом и оптимизация тяжёлых выборок

* **Как работает модуль Views:** Это визуальный конструктор SQL-запросов (на базе плагинов `views_data`), который строит `Select` запрос (`Database API`), применяет проверку прав (`node_access`), пагинацию и рендерит результат через систему кэширования Drupal.
* **Когда Views становится узким местом на Highload:**
  * При 5+ сложных фильтрах по разным полям (`field_*`) Views генерирует 5 `LEFT JOIN` к таблицам `node__field_*`, что может вызвать медленный запрос.
  * **Решения Senior-уровня:**
    1. Использовать **Search API + Elasticsearch / OpenSearch / Solr** для каталогов с фасетной фильтрацией вместо прямых SQL-запросов Views.
    2. Включать кэширование на уровне самого View (по **Cache Tags** или по времени) и использовать `hook_views_query_alter()` для точечной оптимизации сгенерированного SQL.
