---
title: "Сеть, HTTP/3, Docker и эксплуатация PHP в продакшене"
description: "На собеседованиях уровней Middle+ и Senior интервьюеры проверяют не только знание синтаксиса и паттернов, но и понимание того, как PHP-приложение работает в про"
tags: ["php-arch-and-system-design", "operations-observability"]
tracked_components: ["docker-engine", "php"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Сеть, HTTP/3, Docker и эксплуатация PHP в продакшене

На собеседованиях уровней Middle+ и Senior интервьюеры проверяют не только знание синтаксиса и паттернов, но и понимание того, как PHP-приложение работает в продакшн-инфраструктуре: от установления сетевого соединения до корректной остановки контейнера без потери трафика.

---

## Жизненный цикл HTTP-запроса и настройка PHP-FPM

### Путь запроса от браузера до PHP-кода
1. **DNS Lookup:** Браузер разрешает доменное имя в IP-адрес (проверка кэша браузера -> ОС `/etc/hosts` -> резолвер провайдера -> Root/TLD/Authoritative DNS-серверы).
2. **TCP 3-Way Handshake:** Установление надежного транспортного соединения (`SYN` -> `SYN-ACK` -> `ACK`) — добавляет 1 RTT (Round-Trip Time).
3. **TLS Handshake:** Согласование шифров, проверка X.509 сертификата и обмен ключами. В **TLS 1.3** занимает **1 RTT** (или **0-RTT** при повторном подключении с Session Resumption), в отличие от 2 RTT в TLS 1.2.
4. **Reverse Proxy ([Nginx](https://nginx.org/en/docs/)):** Терминирует TLS, отдает статические файлы напрямую с диска, буферизует медленных клиентов и проксирует динамические запросы по бинарному протоколу **FastCGI** (через Unix-сокет `unix:/run/php/php-fpm.sock` или TCP `php-fpm:9000`).
5. **Менеджер процессов ([PHP-FPM](https://www.php.net/manual/ru/install.fpm.configuration.php)):** Master-процесс распределяет входящее FastCGI-соединение свободному Worker-процессу, который выполняет PHP-скрипт и возвращает ответ.

### Режимы работы менеджера процессов PHP-FPM (`pm`)
* **`pm = static`:** Всегда держит в памяти фиксированное количество воркеров (`pm.max_children`). *Плюс:* нулевые накладные расходы на форк новых процессов при резких всплесках трафика (идеально для высоконагруженных выделенных серверов/подов). *Минус:* память занята постоянно, даже при простое.
* **`pm = dynamic`:** Динамически регулирует пул между `pm.min_spare_servers` и `pm.max_spare_servers` (стартует с `pm.start_servers`). Классический выбор по умолчанию для большинства проектов.
* **`pm = ondemand`:** Не запускает воркеры при старте (`0` процессов в простое), порождает процесс только при приходе запроса и убивает после `pm.process_idle_timeout`. *Применение:* dev-окружения, редкие админки, экономия RAM при сотнях микросервисов на одном хосте.

### Формула расчета `pm.max_children` (частый вопрос на собеседовании)
Нельзя ставить `pm.max_children` «на глаз» — если воркеров окажется больше, чем доступной RAM, сработает **Linux OOM Killer** и убьет PHP-FPM или базу данных.

$$\text{pm.max\_children} = \frac{\text{Доступная RAM для PHP}}{\text{Средний размер RSS одного воркера}}$$

* **Пример расчета:** Контейнеру выделено `2048 МБ` RAM. Резервируем `300 МБ` под ОС, Nginx и буферы. Среднее потребление одного PHP-воркера (узнаем через `ps -ylC php-fpm --sort:rss`) составляет `70 МБ`.
  $$\text{pm.max\_children} = \lfloor (2048 - 300) / 70 \rfloor = 24$$
* Обязательно настраивайте `pm.max_requests = 500` (или `1000`), чтобы PHP-FPM плавно перезапускал воркеры после обработки N запросов — это защищает сервер от медленных утечек памяти в сторонних C-расширениях.

---

## Эволюция протоколов: HTTP/1.1 vs HTTP/2 vs HTTP/3 (QUIC)

| Критерий | HTTP/1.1 | HTTP/2 | HTTP/3 |
| :--- | :--- | :--- | :--- |
| **Транспортный протокол** | TCP | TCP (+ TLS 1.2/1.3) | **QUIC поверх UDP** (+ обязательный TLS 1.3) |
| **Формат передачи** | Текстовый (читаемый глазами) | Бинарные фреймы (Binary Framing) | Бинарные фреймы поверх потоков QUIC |
| **Мультиплексирование** | Нет (1 запрос на TCP-соединение; браузеры открывают до 6 параллельных соединений на домен) | Да: десятки параллельных запросов и ответов в одном TCP-соединении | Да: независимые потоки (Streams) внутри одного QUIC-соединения |
| **Проблема Head-of-Line (HoL) Blocking** | Есть и на уровне HTTP, и на уровне TCP | Решена на уровне HTTP, но **остается на уровне TCP** (потеря 1 TCP-пакета тормозит все потоки) | **Полностью решена**: потеря пакета в одном потоке не блокирует остальные потоки |
| **Сжатие заголовков** | Нет (повторяющиеся `Cookie` и `User-Agent` шлются текстом) | **HPACK** (таблица динамических и статических заголовков) | **QPACK** (адаптирован под неупорядоченную доставку пакетов UDP) |
| **Миграция соединений** | Разрыв при смене IP (Wi-Fi -> LTE) | Разрыв при смене IP | **Connection ID**: бесшовное сохранение сессии при смене сети |

---

## HTTP-кэширование (`Cache-Control`, `ETag`, `Stale-While-Revalidate`)

Грамотное HTTP-кэширование позволяет разгрузить PHP и БД на 80–95% для публичных и полустатических API-эндпоинтов с помощью браузерного кэша и CDN (Cloudflare, Varnish, Nginx FastCGI Cache).

### Директивы заголовка `Cache-Control`
* `public` vs `private`: `public` разрешает кэширование и браузеру, и промежуточным прокси/CDN; `private` — **только** в браузере конкретного пользователя (критично для персональных данных!).
* `max-age=60`: ответ считается свежим 60 секунд без обращения к серверу.
* `s-maxage=300`: переопределяет время жизни специально для общих кэшей (CDN / Varnish), игнорируется браузером.
* `no-cache`: **не запрещает** сохранять ответ в кэш, но обязывает каждый раз проверять его актуальность на сервере (валидация) перед показом пользователю.
* `no-store`: полный запрет на сохранение ответа на диск/в память (для банковских выписок, токенов, платежных форм).
* `stale-while-revalidate=30`: разрешает CDN/браузеру мгновенно отдать слегка устаревший ответ в течение 30 секунд после истечения `max-age`, параллельно в фоне обновляя кэш с бэкенда.

### Условные запросы и валидация (`ETag` / `Last-Modified`)
Когда `max-age` истек, браузер отправляет заголовок `If-None-Match: "v1-a8f9c"` со значением `ETag` (хеш содержимого ответа). Если данные не менялись, PHP возвращает пустой ответ со статусом **`304 Not Modified`** — экономится трафик и время сериализации.

```php
<?php

use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;

function catalogAction(Request $request, array $products): Response
{
    $json = json_encode($products, JSON_THROW_ON_ERROR);
    $etag = '"' . hash('xxh128', $json) . '"';

    $response = new Response($json, Response::HTTP_OK, [
        'Content-Type' => 'application/json',
    ]);

    // Настраиваем публичное кэширование + фоновую ревалидацию на CDN
    $response->setPublic();
    $response->setMaxAge(60);
    $response->setSharedMaxAge(300);
    $response->headers->addCacheControlDirective('stale-while-revalidate', '30');
    $response->setEtag($etag);

    // Если клиент прислал совпадающий If-None-Match, Symfony автоматически
    // очистит тело ответа и выставит статус 304 Not Modified
    if ($response->isNotModified($request)) {
        return $response;
    }

    return $response;
}
```

---

## Тонкости HTTP в продакшене: CORS, Trusted Proxies и Keep-Alive

### 1. CORS (Cross-Origin Resource Sharing) и оптимизация Preflight (`OPTIONS`)
* **Simple Requests vs Preflight:** Если фронтенд отправляет `GET` или `POST` с обычными заголовками (`application/x-www-form-urlencoded`, `multipart/form-data`, `text/plain`), браузер делает запрос напрямую. Как только появляется заголовок `Authorization: Bearer ...` или `Content-Type: application/json`, браузер сначала отправляет предварительный запрос **`OPTIONS`** (Preflight).
* **Критическая ошибка конфигурации:** Браузерная спецификация **запрещает** возвращать `Access-Control-Allow-Origin: *` одновременно с `Access-Control-Allow-Credentials: true` (при передаче кук или авторизации нужно указывать точный origin из белого списка).
* **Оптимизация на Highload:** Чтобы миллионы `OPTIONS`-запросов не нагружали PHP-воркеры, передавайте заголовок `Access-Control-Max-Age: 86400` (браузер закэширует разрешение на 24 часа) либо терминируйте `OPTIONS`-запросы прямо на уровне Nginx/API Gateway.

### 2. Reverse Proxy и уязвимость `TrustedProxies`
* Когда перед PHP стоит Nginx, Cloudflare или балансировщик AWS ALB, реальный IP клиента и протокол передаются в заголовках `X-Forwarded-For`, `X-Forwarded-Proto`, `X-Forwarded-Host` (или стандартном RFC 7239 `Forwarded`).
* **Уязвимость подмены заголовков:** Если в Laravel (`TrustProxies` middleware) или Symfony (`framework.trusted_proxies`) указать `*` (доверять всем IP), злоумышленник может напрямую подделать `X-Forwarded-For: 127.0.0.1` для обхода Rate Limiter или подменить `X-Forwarded-Host` для **Host Header Injection** (отправка пользователю ссылки сброса пароля на фишинговый домен).
* **Правило:** В `trusted_proxies` указывайте **только CIDR-подсети** вашего балансировщика / Ingress-контроллера Kubernetes.

### 3. Keep-Alive и Сжатие трафика (`Brotli` / `Zstd` / `Gzip`)
* **Keep-Alive до бэкенда:** Включайте `keepalive` в блоке `upstream` Nginx и `fastcgi_keep_conn on` — это переиспользует открытые соединения к PHP-раннеру/воркерам и защищает сервер от исчерпания эфемерных портов в состоянии `TIME_WAIT` под пиковой нагрузкой.
* **Где и как сжимать:** Сжатие ответов (`Brotli` / `Zstd` для современных браузеров и `Gzip` как fallback) всегда настраивается на уровне **Nginx / CDN**, а не в PHP (`zlib.output_compression = Off`), чтобы не тратить CPU дорогих PHP-воркеров. *Нюанс безопасности (атака BREACH):* не включайте HTTP-сжатие для динамических HTML/JSON-ответов, которые одновременно содержат секрет (например, CSRF-токен) и отражённый пользовательский ввод.

---

## Multi-stage сборки Docker для PHP в продакшене

::: tip Готовые эталонные конфигурации
Полный продакшн Multi-Stage `Dockerfile` для Laravel (с `opcache.validate_timestamps=0` и `STOPSIGNAL SIGQUIT`), схема изоляции БД и локальный `docker-compose.yml` с Nginx Reverse Proxy доступны в разделе [End-to-End 3-Tier Ecosystem Blueprint](/architecture/blueprints/).
:::

В продакшене нельзя использовать монолитный `Dockerfile`, в котором одновременно стоят `gcc`, `autoconf`, `composer`, `npm` и исходники тестов. Многоэтапная сборка (**Multi-stage build**) решает две фундаментальные задачи:

1. **Изоляция сборочного мусора:** Компилятор C/C++, заголовочные файлы (`$PHPIZE_DEPS`), Composer и Node.js (для сборки фронтенда) остаются в промежуточных слоях и не попадают в продакшн.
2. **Безопасность и кэширование слоёв:** Уменьшение размера образа в 3–4 раза (**80–120 МБ** вместо 600+ МБ), запуск от непривилегированного пользователя (`www-data`) и ускорение CI/CD за счёт правильного порядка слоёв (зависимости `composer.json` копируются раньше исходного кода приложения, поэтому при изменении бизнес-логики слой `vendor` берётся из кэша за секунды).

### Эталонный Multi-stage `Dockerfile` (PHP 8.6-FPM Alpine)

```dockerfile
# ==============================================================================
# STAGE 1: Установка Composer-зависимостей (без dev-пакетов)
# ==============================================================================
FROM composer:2.8 AS vendor

WORKDIR /app

# Копируем только файлы зависимостей для эффективного кэширования слоя Docker
COPY composer.json composer.lock ./

RUN composer install \
    --no-dev \
    --no-interaction \
    --no-scripts \
    --prefer-dist \
    --ignore-platform-reqs

# ==============================================================================
# STAGE 2: Продакшн-рантайм (Чистый PHP-FPM без сборочного мусора)
# ==============================================================================
FROM php:8.6.0-fpm-alpine AS production

# Устанавливаем только runtime-библиотеки (libpq, icu) и временно build-зависимости
# для компиляции расширений, удаляя их в том же слое RUN (virtual .build-deps)
RUN apk add --no-cache \
        icu-libs \
        libpq \
        libzip \
    && apk add --no-cache --virtual .build-deps \
        \$PHPIZE_DEPS \
        icu-dev \
        postgresql-dev \
        libzip-dev \
    && docker-php-ext-install -j\$(nproc) \
        intl \
        opcache \
        pdo_pgsql \
        zip \
    && pecl install redis \
    && docker-php-ext-enable redis \
    && apk del .build-deps \
    && rm -rf /tmp/* /var/cache/apk/*

# Копируем продакшн-конфигурации PHP и пула FPM
COPY docker/php/php.ini /usr/local/etc/php/conf.d/99-production.ini
COPY docker/php/www.conf /usr/local/etc/php-fpm.d/www.conf

WORKDIR /var/www/html

# Копируем собранный vendor из Stage 1 и исходный код с правами www-data
COPY --from=vendor --chown=www-data:www-data /app/vendor ./vendor
COPY --chown=www-data:www-data . .

# Оптимизируем автозагрузчик Composer (classmap authoritative)
RUN composer dump-autoload --optimize --classmap-authoritative --no-dev 2>/dev/null || true

# Переключаемся на непривилегированного пользователя (Security Best Practice)
USER www-data

# Сигнал плавной остановки для мастера PHP-FPM
STOPSIGNAL SIGQUIT

EXPOSE 9000
CMD ["php-fpm", "-F"]
```

### Чек-лист оптимизации Dockerfile для PHP-проекта
* **Обязательный `.dockerignore`:** Исключайте `.git`, `.env`, `node_modules`, `vendor`, `tests`, `storage/logs/*` и кэш IDE — это ускоряет отправку контекста сборки в демон Docker и защищает от случайного попадания локальных секретов в слои образа.
* **Виртуальные пакеты в Alpine (`--virtual .build-deps`):** Пакеты для компиляции (`gcc`, `make`, `*-dev`) должны устанавливаться и удаляться **внутри одной инструкции `RUN`** — если удалить их в следующем `RUN`, они всё равно останутся в истории нижнего слоя Docker и продолжат занимать место на диске.
* **Предварительный прогрев OPcache / Кэша фреймворка:** В продакшн-образе на этапе сборки выполняют `php artisan config:cache && php artisan route:cache` (для Laravel) или `php bin/console cache:warmup --env=prod` (для Symfony), чтобы контейнеры в Kubernetes стартовали мгновенно.

---

## Graceful Shutdown в Docker и Kubernetes

При деплое новой версии приложения или масштабировании подов оркестратор (Kubernetes / Docker Swarm) останавливает старые контейнеры. Если убить процесс мгновенно, пользователи получат ошибки **`502 Bad Gateway`**, а фоновые воркеры бросят задачу на полпути с поврежденными данными.

### Как устроен жизненный цикл остановки пода в Kubernetes
1. Kubernetes переводит под в статус `Terminating`, удаляет его IP из `Endpoints` (чтобы балансировщик перестал слать новый трафик) и одновременно отправляет главному процессу контейнера (`PID 1`) сигнал **`SIGTERM`**.
2. Начинается отсчет **`terminationGracePeriodSeconds`** (по умолчанию **30 секунд**).
3. Если по истечении 30 секунд процесс еще жив, ядро Linux посылает безусловный сигнал **`SIGKILL`**, который невозможно перехватить.

### Graceful Shutdown для PHP-FPM
* **Ловушка Linux сигналов:** В PHP-FPM сигнал `SIGTERM` означает *немедленную* остановку, а сигнал **`SIGQUIT`** — **плавную (graceful)** остановку (дождаться завершения текущих активных запросов и не принимать новые).
* **Ловушка `PID 1` в Docker:** Никогда не запускайте PHP-FPM через shell-форму `CMD php-fpm` (в этом случае `PID 1` получает `/bin/sh`, который не пробрасывает сигналы дочерним процессам). Используйте exec-форму `CMD ["php-fpm", "-F"]` и настраивайте `process_control_timeout = 25s` в `php-fpm.conf`, чтобы мастер-процесс дал воркерам время доработать запрос.
**Note:** в PHP-FPM для graceful-остановки используется SIGQUIT (а SIGTERM — быстрая остановка), тогда как в CLI-воркерах очередей и Docker-контейнерах оркестратор Kubernetes посылает именно SIGTERM.

### Graceful Shutdown для долгоживущих воркеров очередей
Воркер (Symfony Messenger, Laravel Queue, Kafka Consumer) ни в коем случае не должен прерываться посреди транзакции БД или обработки сообщения.

* **Нативный подход (`pcntl_signal`):** В PHP 7.1+ включено асинхронное управление сигналами `pcntl_async_signals(true)`, которое избавляет от накладных расходов `declare(ticks=1)`. Обработчик выставляет флаг `$shouldStop = true`, а воркер проверяет его **между** задачами:

```php
<?php

declare(strict_types=1);

pcntl_async_signals(true);

$shouldStop = false;

$shutdownHandler = static function (int $signal) use (&$shouldStop): void {
    echo "Получен сигнал {$signal}. Завершаем текущую задачу и выходим...\n";
    $shouldStop = true;
};

pcntl_signal(SIGTERM, $shutdownHandler);
pcntl_signal(SIGINT, $shutdownHandler);

while (!$shouldStop) {
    $message = $queue->pop(timeoutSeconds: 2);
    if ($message === null) {
        continue;
    }

    // Эта критическая секция гарантированно выполнится до конца,
    // даже если SIGTERM прилетит во время записи в БД
    $db->beginTransaction();
    try {
        processMessage($message);
        $db->commit();
        $queue->ack($message);
    } catch (\Throwable $e) {
        $db->rollBack();
        $queue->nack($message);
    }
}

echo "Воркер корректно остановлен.\n";
```

* **В фреймворках:**
  * **Symfony Console / Messenger:** Встроенная поддержка перехвата сигналов прямо в воркере (`messenger:consume` автоматически завершается после текущего сообщения при получении `SIGTERM`/`SIGINT`) и интерфейс `SignalableCommandInterface` для собственных CLI-команд.
  * **Laravel Horizon / Queue:** Команда `php artisan queue:work` штатно перехватывает `SIGTERM` в PHP 7.1+ с расширением `ext-pcntl` и завершает цикл после текущей задачи.

---

# CI/CD, Стратегии деплоя, Feature Flags и Управление секретами

На собеседованиях уровней Senior и Tech Lead проверяют, как вы выстраиваете безопасную доставку кода от коммита до продакшена (12-Factor App).

## 1. Сравнение стратегий деплоя в Kubernetes

| Стратегия | Как работает | Плюсы и минусы | Совместимость с миграциями БД |
| :--- | :--- | :--- | :--- |
| **Rolling Update** (по умолчанию в K8s) | Постепенно заменяет старые поды на новые (например, по 25% за шаг). | **Плюс:** не требует двойного запаса серверов.<br>**Минус:** несколько минут старый и новый код работают одновременно. | Обязателен паттерн **Expand — Migrate — Contract** (обратная совместимость схемы). |
| **Blue-Green Deployment** | Рядом с текущей средой (**Blue**) поднимается полная копия новой версии (**Green**); балансировщик переключает 100% трафика мгновенно. | **Плюс:** мгновенный откат (Rollback за 1 секунду) переключением роутера.<br>**Минус:** требует $\times 2$ ресурсов на время релиза. | Если используется общая БД — миграции всё равно должны быть обратно совместимы с Blue! |
| **Canary Release** (Канареечный) | Новый релиз получает **1–5% реального трафика**; при нормальных метриках (p99, 5xx) доля плавно растёт до 100%. | **Плюс:** минимизирует радиус поражения (*Blast Radius*) при скрытых багах.<br>**Минус:** сложнее настройка балансировки (Ingress / Argo Rollouts / Istio). | Обязательна обратная совместимость схемы БД. |

## 2. Trunk-Based Development и Feature Flags (Laravel Pennant)
* Вместо долгих веток GitFlow (порождающих конфликты при слиянии) команды применяют **Trunk-Based Development**: короткие PR в `main` ежедневно, а незавершённая функциональность скрывается за **Feature Flags (фича-тоглами)**.
* В Laravel для этого используют официальный пакет **[Laravel Pennant](https://laravel.com/framework/docs/pennant)** (в Symfony — ` Flagception` или Unleash SDK): позволяет включать новую фичу только для внутренних тестировщиков, конкретного `tenant_id` или 10% пользователей и мгновенно выключить её без редеплоя при росте ошибок.

## 3. Управление секретами (Secrets Management)
* **Почему `.env` на продакшен-сервере — плохая практика:** Файл на диске легко случайно закоммитить, утечь через бэкап, RCE или `phpinfo()`, а ротация пароля БД требует ручного обхода всех серверов.
* **Промышленный стандарт (12-Factor App):**
  * Передача конфигурации через переменные окружения контейнера, инжектируемые из централизованного хранилища секретов (**HashiCorp Vault**, **AWS Secrets Manager**, **Kubernetes External Secrets Operator**).
  * **Динамические секреты (Dynamic Secrets в Vault):** Vault сам генерирует временного пользователя и пароль в PostgreSQL с TTL (например, 24 часа) специально для конкретного пода и автоматически отзывает права после смерти контейнера.
