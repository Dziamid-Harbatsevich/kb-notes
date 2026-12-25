---
title: "Node.js (libuv, Streams, Worker Threads), Type Stripping и BFF"
description: "Node.js использует движок V8 и кроссплатформенную C-библиотеку libuv для неблокирующего асинхронного I/O. На собеседованиях Senior FullStack / Backend уровня пр"
tags: ["js", "ts", "nodejs-tooling"]
tracked_components: ["nodejs"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Node.js (`libuv`, Streams, Worker Threads), Type Stripping и BFF

Node.js использует движок **V8** и кроссплатформенную C-библиотеку **`libuv`** для неблокирующего асинхронного I/O. На собеседованиях Senior FullStack / Backend уровня проверяют умение работать с потоками данных без утечек памяти (**Backpressure**), масштабировать CPU-нагрузку и строить прослойку **BFF (Backend-for-Frontend)**.

---

## Потоки (Streams), `Buffer` и обработка Backpressure

Чтение файла или HTTP-ответа на 2 ГБ через `fs.readFile()` целиком загрузит его в кучу V8 (лимит ~1.5–4 ГБ) и уронит процесс по Out-Of-Memory. Для потоковой обработки используют **Streams** (на базе `EventEmitter` и `Buffer` — выделяемого вне кучи V8 блока сырой памяти):

1. **Четыре типа потоков:** `Readable` (чтение), `Writable` (запись), `Duplex` (TCP-сокет), `Transform` (сжатие `zlib`, шифрование `crypto`).
2. **Проблема Backpressure (Противодавления):**
   * Если источник (`Readable`, например быстрый локальный диск) читает данные со скоростью 500 МБ/с, а приёмник (`Writable`, например медленный сетевой клиент) успевает принимать только 5 МБ/с, необработанные чанки будут копиться в RAM до падения процесса.
   * Метод `readable.pipe(writable)` частично решает это (при переполнении буфера `highWaterMark` метод `writable.write()` возвращает `false` и ставит чтение на паузу до события `'drain'`), но `pipe()` **не пробрасывает ошибки** и не закрывает потоки при сбое!
   * **Промышленный стандарт — `pipeline()` из `node:stream/promises`:**

```ts
import { createReadStream, createWriteStream } from 'node:fs';
import { createGzip } from 'node:zlib';
import { pipeline } from 'node:stream/promises';

export async function compressLargeLog(inputPath: string, outputPath: string): Promise<void> {
  // pipeline автоматически управляет Backpressure, корректно закрывает все потоки
  // при любой ошибке и пробрасывает исключение в try/catch
  await pipeline(
    createReadStream(inputPath),
    createGzip(),
    createWriteStream(outputPath),
  );
}
```

---

## Масштабирование Node.js: `Cluster` vs `Worker Threads`

Один инстанс Node.js исполняет JS-код в **одном потоке**, поэтому тяжёлая CPU-задача (генерация PDF, парсинг огромного XML, криптография) заблокирует Event Loop для всех остальных HTTP-запросов.

| Механизм | Как устроен | Когда применять |
| :--- | :--- | :--- |
| **`node:cluster` (или реплики подов в Kubernetes)** | Запускает $N$ независимых OS-процессов Node.js (по числу ядер CPU), разделяющих один TCP-порт. | Горизонтальное масштабирование HTTP/WebSocket-сервера по всем ядрам машины (в K8s вместо `cluster` обычно запускают $N$ однопоточных подов). |
| **`node:worker_threads`** | Создаёт изолированные потоки с собственным экземпляром V8 и Event Loop внутри **одного процесса**; могут разделять память через `SharedArrayBuffer` / `Atomics`. | Вынос тяжёлых **CPU-bound** вычислений (обработка изображений, сложные расчёты, парсинг) без блокировки главного потока. |
| **`node:child_process` (`spawn` / `execFile`)** | Запуск внешних системных утилит (например, `ffmpeg`, `wkhtmltopdf`). | Интеграция с нативными CLI-инструментами ОС. |

---

## Современный рантайм Node.js (22–24+), Bun и Deno

* **Нативная поддержка TypeScript (Type Stripping):** В современных версиях Node.js (включено по умолчанию в Node 23.6+ / 24 LTS) рантайм умеет запускать `.ts` файлы напрямую (`node app.ts`) без `ts-node` или предварительной компиляции, вырезая аннотации типов на лету (поддерживаются стандартные типы, но не устаревшие `enum` или `namespace`).
* **Встроенные возможности из коробки:** Нативный `fetch`, `WebSocket`-клиент, встроенный тест-раннер `node:test`, парсер аргументов `util.parseArgs` и поддержка `.env` файлов (`node --env-file=.env`).
* **Сравнение с Bun и Deno:**
  * **Bun** написан на Zig поверх движка **JavaScriptCore** (Safari) — отличается сверхбыстрым холодным стартом, встроенным сборщиком и менеджером пакетов, но уступает Node.js по зрелости и совместимости редких нативных C++ аддонов в крупном Enterprise.
  * **Deno** делает упор на безопасность (явные разрешения `--allow-net`, `--allow-read`) и совместимость с веб-стандартами.

---

## Фреймворки (Fastify vs NestJS) и паттерн BFF (Backend-for-Frontend)

* **Fastify vs Express vs NestJS:**
  * **Fastify** — стандарт высокой производительности в Node.js (до 2–3x быстрее устаревшего Express за счёт кодогенерации JSON-сериализации `fast-json-stringify` по JSON Schema и дерева роутов `find-my-way`).
  * **NestJS** — архитектурный фреймворк поверх Express/Fastify с модулями, DI-контейнером и декораторами (идеален для крупных команд, привыкших к Angular или Symfony).
* **Паттерн BFF (Backend-for-Frontend):** Прослойка на Node.js/TypeScript между фронтендом (Web / Mobile Expo) и внутренними микросервисами (Go / PHP), которая агрегирует ответы нескольких сервисов в один удобный для UI payload, преобразует gRPC в REST/JSON и безопасно управляет сессионными `HttpOnly` куками.
