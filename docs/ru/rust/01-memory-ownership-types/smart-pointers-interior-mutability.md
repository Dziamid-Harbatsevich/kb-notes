---
title: "Умные указатели и Interior Mutability (Box, Rc, Arc, Mutex, Cow)"
description: "Когда граф объектов не укладывается в строгое дерево единственного владельца (например, разделяемый конфиг между потоками, циклические структуры или кэш), в Rus"
tags: ["rust", "memory-ownership-types"]
tracked_components: ["rust"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Умные указатели и Interior Mutability (`Box`, `Rc`, `Arc`, `Mutex`, `Cow`)

Когда граф объектов не укладывается в строгое дерево единственного владельца (например, разделяемый конфиг между потоками, циклические структуры или кэш), в Rust используют **умные указатели (Smart Pointers)** из стандартной библиотеки.

---

## Шпаргалка по умным указателям Rust

| Указатель | Владение и Потокобезопасность | Где и зачем применяется |
| :--- | :--- | :--- |
| **`Box<T>`** | Единоличный владелец в куче (не `Sync` сам по себе, только если `T: Sync`). | Размещение крупных структур в куче, рекурсивные типы (`enum Node { Leaf, Next(Box<Node>) }`) и трейт-объекты `Box<dyn Error>`. |
| **`Rc<T>`** | Подсчёт ссылок (**один поток**, не атомарный). | Разделяемое чтение данных внутри одного потока без накладных расходов на атомарные операции. |
| **`Arc<T>`** | Атомарный подсчёт ссылок (**многопоточный**, `Send + Sync`). | **Главный инструмент в Tokio / Axum:** передача общего состояния (`AppState`), пулов БД и конфигов в конкурентные задачи и потоки. |
| **`RefCell<T>`** | Проверка правил заимствования **в рантайме** (один поток). | Паттерн *Interior Mutability* (мутация данных через `&self` в однопоточном коде; при нарушении правил — `panic!`). |
| **`Mutex<T>` / `RwLock<T>`** | Потокобезопасная блокировка ОС/асинхронная с защитой данных внутри. | **Ключевое отличие от Go:** в Rust `Mutex<T>` **оборачивает сами данные**, делая физически невозможным доступ к `T` без захвата `.lock()`. |
| **`Cow<'a, T>`** | *Clone-on-Write* (заимствованные или владеющие данные). | Возврат `&str` без аллокации, если строку не нужно менять, и выделение `String` только при реальной модификации. |

---

## Связка `Arc<Mutex<T>>` и `Arc<RwLock<T>>` в многопоточном коде

В Rust `Arc<T>` даёт разделяемое *неизменяемое* владение между потоками. Чтобы безопасно изменять общее состояние из разных потоков или задач Tokio, `Arc` комбинируют с `Mutex` или `RwLock`:

```rust
use std::collections::HashMap;
use std::sync::{Arc, RwLock};
use std::thread;

fn main() {
    // Данные защищены RwLock внутри потокобезопасного счётчика ссылок Arc
    let cache: Arc<RwLock<HashMap<String, i64>>> = Arc::new(RwLock::new(HashMap::new()));

    let cache_writer = Arc::clone(&cache);
    let handle = thread::spawn(move || {
        let mut map = cache_writer.write().expect("rwlock poisoned");
        map.insert(String::from("balance"), 5000);
        // При выходе из scope guard `map` автоматически освобождает блокировку (RAII)!
    });

    handle.join().unwrap();

    let map = cache.read().expect("rwlock poisoned");
    println!("Balance: {:?}", map.get("balance"));
}
```

* **Важное предупреждение для `async` (Tokio):** Никогда не удерживайте блокировку стандартного `std::sync::Mutex` через точку `.await` — это заблокирует рабочий поток планировщика Tokio и может привести к deadlock! Если блокировку нужно держать через `.await`, используйте асинхронный `tokio::sync::Mutex` (а для коротких операций без `.await` быстрее стандартный `std::sync::Mutex` или `parking_lot::Mutex`).

---

## Zero-Copy оптимизация с `Cow<'a, str>`

```rust
use std::borrow::Cow;

// Если входная строка не содержит пробелов, функция возвращает заимствованный срез &'a str (0 аллокаций!).
// Если пробелы есть — аллоцирует новую String и возвращает Cow::Owned.
fn normalize_slug(input: &str) -> Cow<'_, str> {
    if !input.contains(' ') {
        Cow::Borrowed(input)
    } else {
        Cow::Owned(input.replace(' ', "-").to_lowercase())
    }
}
```
