---
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
title: "Output Buffering в PHP: пайплайн zend_write, стек буферов и SAPI"
description: "Как устроен вывод данных внутри Zend Engine: zend_write, php_output_write, стек буферов (OG), буферизация чанками (Chunking), ob_implicit_flush и взаимодействие с SAPI (FPM/CLI)."
tags: [php, zend-engine, output-buffering, sapi, fpm, memory]
tracked_components: ["php"]
---

# Output Buffering в PHP: от `zend_write` до SAPI

Когда PHP выполняет `echo`, `print` или выводит текст вне тегов `<?php ... ?>`, байты не улетают в сокет мгновенно. Они проходят через многослойный конвейер буферизации внутри ядра (`main/output.c`).

---

## 1. Архитектура пайплайна вывода

```text
echo / print / inline HTML
         │
         ▼
   zend_write()          ◄── Указатель на функцию вывода в Zend Engine
         │
         ▼
  php_output_write()     ◄── Единая точка входа слоя буферизации (main/output.c)
         │
         ├──► [ Активен пользовательский буфер (ob_start)? ] ──► Стек OG(handlers) (LIFO)
         │
         ├──► [ Активен системный буфер (output_buffering)? ] ─► Буфер SAPI / PHP
         │
         ▼
  sapi_module.ub_write() ◄── Unbuffered write конкретного SAPI (FPM, CLI, Apache)
         │
         ▼
  Веб-сервер (Nginx) / Терминал (STDOUT)
```

### Ключевые точки перехвата в C-ядре
1. **`zend_write`:** Глобальный указатель на функцию, который Zend VM вызывает при исполнении опкода `ZEND_ECHO` или `ZEND_PRINT`. По умолчанию указывает на `php_output_write`.
2. **`OG(handlers)` (`zend_stack`):** Стек активных буферов (Output Globals). Буферы работают по принципу **LIFO** (Last In, First Out): верхний буфер перехватывает вывод и при сбросе (`ob_end_flush`) передаёт данные не в SAPI, а **нижележащему буферу** в стеке.
3. **`sapi_module.ub_write`:** Низкоуровневая запись в конкретный SAPI:
   * В **PHP-FPM** данные упаковываются в бинарные записи протокола **FastCGI** (`FCGI_STDOUT`) и отправляются в сокет Nginx/Apache.
   * В **CLI** байты пишутся напрямую в файловый дескриптор `STDOUT` (`write(1, ...)`).

---

## 2. Три уровня буферизации в продакшене

На собеседованиях часто путают буферизацию PHP с буферизацией нижележащих слоёв. В реальном запросе PHP-FPM данные проходят минимум три очереди:

| Уровень | Где настраивается | Что делает | Как принудительно сбросить |
| :--- | :--- | :--- | :--- |
| **1. Userland стек** | `ob_start()` в коде | Позволяет перехватывать, модифицировать (gzip, шаблонизаторы) или отбрасывать вывод в рантайме | `ob_flush()` / `ob_end_flush()` |
| **2. PHP SAPI буфер** | `output_buffering` в `php.ini` (`4096` байт по умолчанию для FPM, `0` для CLI) | Копит вывод до заполнения чанка перед передачей в `ub_write` (и позволяет слать `header()` после `echo`) | `flush()` |
| **3. Веб-сервер (Nginx)** | `fastcgi_buffering`, `fastcgi_buffer_size` | Буферизует ответ от FPM целиком, чтобы быстрее освободить воркер PHP от медленного клиента | Заголовок `X-Accel-Buffering: no` |

::: warning Почему `flush()` не работает без `ob_flush()` и заголовка для Nginx
Вызов одного только `flush()` сбрасывает буфер SAPI, но **не трогает** активные буферы `ob_start()`. Для реализации стриминга (SSE, AI-токены, прогресс-бары) нужны все три шага:
```php
header('X-Accel-Buffering: no'); // 1. Отключаем буферизацию в Nginx
while (ob_get_level() > 0) {
    ob_end_flush();              // 2. Сбрасываем и закрываем все буферы PHP
}
ob_implicit_flush(true);         // 3. Включаем авто-вызов sapi_module.flush() после каждого write
```
:::

---

## 3. Разбиение на чанки (`chunk_size`) и потребление памяти

По умолчанию `ob_start()` создаёт неограниченный буфер (растёт в памяти PHP до `memory_limit`), который сбрасывается только при вызове `ob_end_*()` или в конце запроса (`php_request_shutdown`).

Второй аргумент `ob_start(?callable $callback, int $chunk_size = 0, int $flags = PHP_OUTPUT_HANDLER_STDFLAGS)` задаёт **размер чанка в байтах**:

```php no-verify
// Буфер будет автоматически вызывать callback и сбрасывать данные
// каждый раз, когда накопится >= 8192 байт (8 КБ)
ob_start(function (string buffer, int phase): string {
    return strtoupper($buffer);
}, 8192);

for ($i = 0; i < 10₀₀₀; i++) {
    echo str_repeat('a', 1024); // Память не утекает в OOM, сброс идёт порциями по 8 КБ
}
ob_end_flush();
```

* **`$chunk_size = 0` (дефолт):** Буфер копится в памяти до явного сброса или завершения скрипта.
* **`$chunk_size > 0`:** Как только размер внутреннего `php_output_buffer` достигает порога, ядро автоматически вызывает `$callback` (с флагом `PHP_OUTPUT_HANDLER_WRITE`) и проталкивает результат вниз по стеку.

---

## 4. Жизненный цикл буфера и фазы `$phase`

Callback-функция в `ob_start()` принимает два аргумента: `function(string $buffer, int $phase): string`. Битовая маска `$phase` сообщает обработчику, почему он вызван:

| Константа | Значение | Когда вызывается |
| :--- | :--- | :--- |
| `PHP_OUTPUT_HANDLER_START` | `1` | Первый сброс данных из этого буфера |
| `PHP_OUTPUT_HANDLER_WRITE` | `0` | Промежуточный сброс (по `ob_flush()` или достижении `chunk_size`) |
| `PHP_OUTPUT_HANDLER_FLUSH` | `4` | Явный вызов `ob_flush()` |
| `PHP_OUTPUT_HANDLER_CLEAN` | `2` | Вызов `ob_clean()` или `ob_end_clean()` (возвращаемое значение игнорируется) |
| `PHP_OUTPUT_HANDLER_FINAL` | `8` | Закрытие буфера (`ob_end_flush()`, `ob_get_clean()` или shutdown скрипта) |

::: danger Чего нельзя делать внутри callback-функции `ob_start`
Внутри обработчика буфера **запрещено** вызывать любые функции слоя `ob_*` (`ob_start`, `ob_get_contents`, `ob_end_clean` и т.д.) или `print_r($var, false)` без второго параметра `true`. Ядро блокирует рекурсивный вход в `php_output_op` и выбросит `Fatal error: Cannot use output buffering in output buffering display handlers`.
:::

---

## 5. HTTP-заголовки, `exit` и исключения

### Почему `header()` падает с `Cannot modify header information`
HTTP-заголовки обязаны уйти в SAPI **раньше первого байта тела ответа**.
* Если `output_buffering` включён (например, `4096`) или открыт `ob_start()`, первые `echo` попадают в RAM-буфер, а заголовки копятся отдельно в `SG(sapi_headers)`.
* Как только буфер переполняется (выведено `> 4096` байт) или вызывается `ob_end_flush()`, PHP сначала отправляет все накопленные заголовки через `sapi_send_headers()`, и только затем тело. Любой вызов `header()` после этого момента вызывает `Warning: Cannot modify header information - headers already sent`.

### Что происходит с буферами при `exit` или неперехваченном `Throwable`
При штатном завершении скрипта, вызове `exit` / `die` или фатальной ошибке PHP проходит стадию **`php_request_shutdown()`**, которая принудительно делает `flush` всех открытых пользовательских буферов сверху вниз:

```php
ob_start();
echo "Черновик ответа";
exit; // Выведет "Черновик ответа"! Буфер не отбрасывается, а сбрасывается при shutdown.
```

Поэтому при перехвате исключений (например, при рендеринге шаблона в фреймворке) буфер нужно чистить явно в блоке `catch` / `finally`, иначе битая вёрстка утечёт клиенту перед страницей 500 ошибки:

```php
$level = ob_get_level();
ob_start();
try {
    renderView();
    return ob_get_clean();
} catch (\Throwable $e) {
    while (ob_get_level() > $level) {
        ob_end_clean(); // Очищаем все буферы, открытые внутри try
    }
    throw $e;
}
```

---

## 6. Мини-блиц для самопроверки

::: details 1. Почему в PHP CLI по умолчанию `echo` выводит текст сразу, а в PHP-FPM `header()` работает даже после `echo "test";`?
В CLI значение директивы `output_buffering` захардкожено в `0` (буфер отключён, байты сразу идут в `STDOUT`). В PHP-FPM `output_buffering = 4096`, поэтому строка `"test"` остаётся в буфере PHP, заголовки ещё не отправлены в FastCGI-сокет, и вызов `header()` не вызывает предупреждения.
:::

::: details 2. Чем `ob_get_clean()` отличается от связки `ob_get_contents()` + `ob_end_clean()`?
По функциональности они идентичны (возвращают содержимое верхнего буфера и уничтожают его без отправки вниз по стеку), но `ob_get_clean()` выполняется за один вызов C-функции в Zend VM без создания промежуточной копии `zend_string` на этапе чтения.
:::
