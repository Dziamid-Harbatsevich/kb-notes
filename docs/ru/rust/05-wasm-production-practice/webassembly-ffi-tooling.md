---
title: "WebAssembly (wasm-bindgen), FFI для PHP/Node.js и Cargo"
description: "Одно из главных практических применений Rust для FullStack-инженера — использование его как ускорителя критических участков внутри существующих приложений на Ja"
tags: ["rust", "wasm-production-practice"]
tracked_components: ["rust"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# WebAssembly (`wasm-bindgen`), FFI для PHP/Node.js и Cargo

Одно из главных практических применений Rust для FullStack-инженера — использование его как **ускорителя критических участков** внутри существующих приложений на **JavaScript/TypeScript** (через WebAssembly или NAPI-RS) и **PHP** (через нативные расширения `ext-php-rs` / FFI).

---

## Rust $\rightarrow$ WebAssembly (`wasm32-unknown-unknown`) для JS/TS и Edge

В отличие от Go (чей Wasm-бинарник тянет за собой сборщик мусора и рантайм весом ~2–10 МБ), Rust **не имеет рантайма и GC**, поэтому компилируется в сверхкомпактные `.wasm` модули (**20–150 КБ**) с нативной скоростью выполнения.

* **Инструментарий:** `wasm-pack` + крейт **`wasm-bindgen`** (автоматически генерирует TypeScript `.d.ts` определения и прослойку для обмена строками/структурами между линейной памятью Wasm и кучей V8).
* **Где применяется на практике:**
  * Клиентская обработка изображений/видео, парсинг больших CSV/Excel, шифрование и сжатие в браузере без фризов UI.
  * **Cloudflare Workers / Fastly Compute:** Запуск Rust-кода на Edge PoP с холодным стартом **< 1 мс**.

```rust no-verify
use wasm_bindgen::prelude::*;

// Экспортируем функцию в JavaScript с автоматической генерацией TypeScript-типов
#[wasm_bindgen]
pub fn calculate_discount_hash(payload: &str, discount_bps: u32) -> String {
    let checksum: u64 = payload.bytes().map(|b| b as u64).sum();
    format!("v1:{}:{}", discount_bps, checksum)
}
```

---

## Нативные расширения (FFI) для Node.js и PHP

1. **Node.js (`napi-rs`):**
   * Позволяет писать нативные аддоны для Node.js (`.node` бинарники) на безопасном Rust без ручного управления C++ API V8 (именно на `napi-rs` построены `SWC`, `Oxc`, `Rolldown` и `Prisma` движки).
2. **PHP (`ext-php-rs` и `FFI`):**
   * Вы можете скомпилировать библиотеку на Rust в динамическую библиотеку `libmy_engine.so` (с атрибутом `#[unsafe(no_mangle)] pub extern "C" fn ...`) и вызывать её из PHP 8.6 через встроенный класс **`FFI::cdef()`** или собрать полноценное нативное расширение Zend Engine через крейт **`ext-php-rs`**.

---

## Экосистема `Cargo` и Линтер `Clippy`

* **`Cargo.toml` и `Cargo.lock`:** Единый менеджер пакетов, система сборки и тест-раннер. Для приложений `Cargo.lock` всегда коммитится в Git для воспроизводимых сборок.
* **Workspaces (`[workspace]`):** Встроенная поддержка монорепозиториев с общим `Cargo.lock` и единой директорией кэша сборки `target/`.
* **`cargo clippy`:** Эталонный статический анализатор Rust (более 700 правил), который не просто ищет баги, но и обучает идиоматичному Rust (например, подсказывает заменить `&String` на `&str` или убрать лишний `.clone()`).
* **Ускорение компиляции и линковки (Rust 1.85–1.100.1):** Использование быстрого системного линковщика **LLD** по умолчанию на Linux `x86_64-unknown-linux-gnu` и параллельного фронтенда компилятора сокращает время инкрементальной пересборки в CI и локально.
* **Строгие правила `unsafe` (2024 Edition):** Внешние C-блоки объявляются как `unsafe extern "C"`, а атрибуты экспорта символов требуют явного `#[unsafe(no_mangle)]` и `#[unsafe(export_name = "...")]`.
