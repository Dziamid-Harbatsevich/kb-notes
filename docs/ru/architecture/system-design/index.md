---
title: "System Design: 45-минутный Playbook и руководство по оценке"
description: "Повторяемый языконезависимый фреймворк для прохождения System Design интервью уровней Senior, Staff и Tech Lead, а также канонические кейсы архитектуры."
tags: ["architecture", "system-design"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# System Design: 45-минутный Playbook и руководство по оценке

Этот трек предлагает повторяемый, независимый от языка программирования фреймворк для прохождения открытых интервью по System Design уровней **Senior, Staff и Tech Lead**, а также разбор канонических кейсов, охватывающих высоконагруженные хранилища, кэширование, real-time обмен сообщениями и геопространственные системы.

---

## 45-минутный Playbook для System Design интервью

| Временное окно | Этап | Конкретные действия и результаты |
| :--- | :--- | :--- |
| **0–5 мин** | **Уточнение требований и скоупа** | Определите **Functional Requirements** (топ 3–4 ключевых пользовательских сценария) и **Non-Functional Requirements** (DAU/MAU, соотношение read-to-write, SLA доступности `99.9%` vs. `99.99%`, задержка `p99`, приоритет consistency vs. availability). |
| **5–10 мин** | **Back-of-the-Envelope оценка** | Рассчитайте средний и пиковый **QPS / RPS** (`Peak = 2x–3x Avg`), рост **Storage** за 5 лет, пропускную способность **Bandwidth** (ingress/egress) и объём **Cache RAM** (правило `80/20` — кэширование топ-20% горячего рабочего набора). |
| **10–20 мин** | **High-Level Design (HLD) и API** | Набросайте сквозную схему архитектуры (`Client -> Edge/LB -> Stateless Services -> Cache/Queue -> Storage`). Опишите базовые контракты REST/gRPC/WebSocket и схемы основных таблиц БД. |
| **20–38 мин** | **Deep Dive и устранение узких мест** | Проактивно разберите 2–3 самых сложных bottleneck: ключи шардирования, защиту от hot-keys, асинхронный fan-out, идемпотентность, распределённые блокировки или выбор движка хранения (**LSM-Tree vs. B+Tree**). |
| **38–45 мин** | **Режимы отказов, Observability и итоги** | Пройдитесь по единым точкам отказа (SPOFs), multi-region failover, circuit breakers, load shedding и ключевым метрикам RED/USE. |

---

## Цифры задержек (Latency) и ёмкости (Capacity), которые должен знать каждый архитектор

### Справочные значения Latency
* **Обращение к L1 / L2 CPU Cache:** `~1–5 ns`
* **Обращение к оперативной памяти (RAM):** `~100 ns`
* **Сетевой запрос к Redis / Memcached в памяти (внутри одной AZ):** `~0.5–1 ms`
* **Случайное чтение с NVMe SSD (4 KB):** `~50–150 µs` (`0.1 ms`)
* **Сетевой Round-Trip внутри одного дата-центра:** `~0.5 ms`
* **Точечный запрос по индексу в PostgreSQL / MySQL:** `~1–5 ms`
* **Межконтинентальный сетевой Round-Trip (US-East $\leftrightarrow$ Europe):** `~70–100 ms`

### Эмпирические правила расчёта пропускной способности и сайзинга
* **Секунд в сутках:** $86\,400 \approx \mathbf{10^5\text{ sec/day}}$ (например, $100\text{M}$ запросов/день $\approx 1\,000\text{ RPS}$ в среднем, $\approx 3\,000\text{ RPS}$ на пике).
* **Секунд в месяце / году:** $\approx 2.5 \times 10^6\text{ sec/month}$; $\approx 3 \times 10^7\text{ sec/year}$.
* **Ориентиры пропускной способности одного узла:**
  * **Stateless API Server (Go / FrankenPHP):** `5,000–25,000+ RPS` (ограничен CPU/сетью).
  * **Один шард Redis:** `~80,000–100,000 ops/sec` (`sub-millisecond` задержка).
  * **Primary-узел PostgreSQL / MySQL (NVMe):** `~5,000–15,000 write TPS`, `~30,000+ read QPS`.
  * **Одна партиция Apache Kafka:** `~10–50 MB/s` последовательной пропускной способности диска.

---

## Дорожная карта кейсов

* **[Базовые строительные блоки: балансировщики, движки хранения и Edge-маршрутизация](./01-building-blocks-storage-network.md)** — L4 vs. L7 Load Balancers, внутреннее устройство B+Tree vs. LSM-Tree, GeoDNS, Anycast и долгоживущие соединения.
* **[Распределённые уникальные ID и URL Shortener](./02-case-url-shortener-id-generator.md)** — 64-битные Snowflake ID, UUIDv7, Key Generation Service (KGS), кодирование Base62 и кэширование редиректов на 100k RPS.
* **[Распределённый Rate Limiter и API Gateway](./03-case-rate-limiter-api-gateway.md)** — Token Bucket, Leaky Bucket, Sliding Window Log/Counter, атомарные Lua-скрипты в Redis и режимы отказов.
* **[Социальная новостная лента (News Feed & Timeline)](./04-case-news-feed-social-graph.md)** — Fan-out on Write (Push) vs. Fan-out on Read (Pull), гибридная модель для знаменитостей и курсорная пагинация.
* **[Real-Time чат и система статусов (Presence)](./05-case-chat-realtime-messaging.md)** — stateful WebSocket-шлюзы, service discovery, причинное упорядочивание сообщений (causal ordering), групповой fan-out и офлайн push-синхронизация.
* **[Распределённый Web Crawler и поисковая индексация](./06-case-distributed-web-crawler.md)** — правила вежливости (politeness) и очереди по хостам, URL Frontier, Bloom Filters, поиск нечётких дубликатов через SimHash и кэширование DNS.
* **[Видеостриминг и медиа-пайплайн](./07-case-video-streaming-media.md)** — multipart-загрузки через presigned S3 URL, DAG-воркеры транскодирования, Adaptive Bitrate Streaming (HLS/DASH) и доставка через multi-CDN.
* **[Геопространственные системы и Ride-Hailing](./08-case-geolocation-ride-hailing.md)** — Geohash, QuadTree, Google S2, гексагоны Uber H3, высокочастотный приём координат водителей и матчинг в реальном времени.
* **[AI Inference Gateway и распределённая RAG-платформа](./09-case-ai-inference-rag-platform.md)** — токеновый rate limiting (TPM/RPM), семантическое кэширование, маршрутизация на GPU с учётом префиксов KV-кэша и гибридный поиск HNSW + BM25.
* **[Распределённое облачное хранилище и синхронизация файлов](./10-case-cloud-file-storage-sync.md)** — content-defined chunking (FastCDC), контентно-адресуемая дедупликация по SHA-256, дельта-синхронизация и WebSocket-уведомления между устройствами.

---

## Быстрые формулы оценки ёмкости и матрица выбора хранилищ

### Формулы для быстрых расчётов (Back-of-the-Envelope)
* **Средний RPS:** $\text{RPS}_{\text{avg}} = \frac{\text{DAU} \times \text{Requests per User per Day}}{86\,400\text{ (\approx 10^5)}}$
* **Пиковый RPS:** $\text{RPS}_{\text{peak}} = \text{RPS}_{\text{avg}} \times (2\text{ to }3)$ (используйте $5\times$–$10\times$ для сценариев распродаж / билетных дропов).
* **Хранилище на 5 лет:** $\text{Daily New Records} \times \text{Avg Record Size (Bytes)} \times 365 \times 5 \times \text{Replication Factor (3)}$.
* **Полоса пропускания (Ingress/Egress):** $\text{RPS}_{\text{peak}} \times \text{Avg Payload Size (Bytes)} \times 8\text{ bits}$.

### Матрица выбора хранилищ и брокеров сообщений

| Требование рабочей нагрузки | Основной выбор | Почему не подходят альтернативы |
| :--- | :--- | :--- |
| **ACID-транзакции, сложные JOIN, реляционная целостность** | **PostgreSQL / MySQL (InnoDB)** | NoSQL-системы не поддерживают многотабличные ACID JOIN и строгие реляционные ограничения. |
| **Высокая нагрузка на запись (`100k+ TPS`), временные ряды, история чатов** | **Cassandra / ScyllaDB (LSM-Tree)** | Primary-узлы на B+Tree страдают от насыщения дискового I/O из-за случайных разбиений страниц (page splits) при массовой записи. |
| **Sub-millisecond кэш, лидерборды, rate limiting, блокировки** | **Redis / Valkey** | Дисковые БД не способны выдерживать `100k+ ops/sec` с задержкой `< 1 ms` на один узел. |
| **Полнотекстовый поиск, фасетная фильтрация, агрегация логов** | **Elasticsearch / OpenSearch** | SQL-запросы `LIKE '%term%'` вызывают полное сканирование таблиц; инвертированные индексы решают фасетный поиск за миллисекунды. |
| **Колоночная OLAP-аналитика по миллиардам строк** | **ClickHouse / Apache Iceberg** | Строковые OLTP-движки считывают с диска целые строки вместо сканирования сжатых отдельных колонок. |
| **Надёжный стриминг событий, возможность перечитывания (replay), высокая пропускная способность** | **Apache Kafka** | Классические брокеры сообщений (RabbitMQ) удаляют сообщения после ACK и не поддерживают повторное чтение партиционированного лога. |

