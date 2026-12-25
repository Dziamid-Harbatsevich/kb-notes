---
title: "Задачи «Скомпилируется ли этот код?» и Блиц-шпаргалка по Rust"
description: "На собеседованиях по Rust главная проверка знания языка строится вокруг коротких фрагментов кода с вопросом: «Скомпилируется ли этот код? Если нет — почему и ка"
tags: ["rust", "wasm-production-practice"]
tracked_components: ["rust", "postgres", "docker-engine"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Задачи «Скомпилируется ли этот код?» и Блиц-шпаргалка по Rust

На собеседованиях по Rust главная проверка знания языка строится вокруг коротких фрагментов кода с вопросом: **«Скомпилируется ли этот код? Если нет — почему и как исправить?»**.

---

## Задачи «Скомпилируется ли этот код?» (Borrow Checker, Lifetimes, Send/Sync)

### 1. Ловушка `Move` при передаче `String` в функцию
```rust no-verify
fn print_len(s: String) {
    println!("{}", s.len());
}

fn main() {
    let name = String::from("Rust");
    print_len(name);
    println!("{}", name);
}
```
* **Вердикт:** **Ошибка компиляции** (`borrow of moved value: name`).
* **Почему:** `String` не реализует `Copy`. Вызов `print_len(name)` передал владение внутрь функции, где `name` был уничтожен (`drop`) при выходе из неё.
* **Решение:** Изменить сигнатуру на `fn print_len(s: &str)` и вызывать `print_len(&name)`.

### 2. Одновременное неизменяемое и изменяемое заимствование (Non-Lexical Lifetimes)
```rust no-verify
fn main() {
    let mut v = vec![1, 2, 3];
    let first = &v[0];
    v.push(4);
    println!("{}", first);
}
```
* **Вердикт:** **Ошибка компиляции** (`cannot borrow v as mutable because it is also borrowed as immutable`).
* **Почему:** Вызов `v.push(4)` может привести к реаллокации массива в куче по новому адресу памяти, что превратило бы ссылку `first` в висячий указатель (Dangling Pointer). (Если убрать `println!("{}", first)` *после* `push`, код скомпилируется благодаря Non-Lexical Lifetimes — жизнь `first` закончится до `push`).

### 3. Возврат ссылки на локальную переменную (Dangling Reference)
```rust no-verify
fn create_greeting() -> &str {
    let s = String::from("Hello");
    &s
}
```
* **Вердикт:** **Ошибка компиляции** (`missing lifetime specifier` / возврат ссылки на данные текущей функции).
* **Почему:** Переменная `s` будет уничтожена в конце `create_greeting()`, поэтому вернуть ссылку `&s` наружу невозможно.
* **Решение:** Вернуть владеющий тип `String` (или `'static` литерал `&'static str`).

### 4. Удержание `std::sync::MutexGuard` через точку `.await`
```rust no-verify
use std::sync::{Arc, Mutex};

async fn update(counter: Arc<Mutex<i32>>) {
    let mut guard = counter.lock().unwrap();
    *guard += 1;
    tokio::time::sleep(std::time::Duration::from_millis(10)).await;
}
```
* **Вердикт:** Если передать `update(...)` в `tokio::spawn(...)` — **ошибка компиляции** (`future cannot be sent between threads safely`, так как `MutexGuard` не реализует `Send`!).
* **Почему:** OS-мьютекс должен разблокироваться в том же потоке ОС, в котором был захвачен, а Tokio после `.await` может возобновить задачу на другом потоке.
* **Решение:** Либо ограничить scope блока `{ let mut guard = ...; *guard += 1; }` до `.await`, либо использовать `tokio::sync::Mutex`.

### 5. Изменение поля структуры внутри `Arc<T>` без Interior Mutability
```rust no-verify
use std::sync::Arc;

struct Config { debug: bool }

fn main() {
    let cfg = Arc::new(Config { debug: false });
    cfg.debug = true;
}
```
* **Вердикт:** **Ошибка компиляции** (`cannot assign to data in an Arc`).
* **Почему:** `Arc<T>` предоставляет только разделяемое неизменяемое заимствование `&T`. Для мутации нужно обернуть поле или структуру в `Mutex` / `RwLock` / `AtomicBool`.

### 6. Цикл `for item in vec` и повторное использование вектора
```rust no-verify
fn main() {
    let items = vec![String::from("a"), String::from("b")];
    for item in items {
        println!("{}", item);
    }
    println!("Count: {}", items.len());
}
```
* **Вердикт:** **Ошибка компиляции** (`borrow of moved value: items`).
* **Почему:** `for item in items` неявно вызывает `items.into_iter()`, потребляя вектор по значению.
* **Решение:** Итерировать по ссылке: `for item in &items`.

---

## Блиц-шпаргалка по Rust перед собеседованием (15 минут)

* **Ownership & Borrowing:** У каждого значения **один владелец**; выход из scope вызывает деструктор `drop()` (RAII, нет GC). В одном scope разрешено либо сколько угодно `&T`, либо **ровно одна** `&mut T` (проверка на этапе компиляции). В параметрах функций принимаем срезы `&str` и `&[T]`.
* **Умные указатели:** `Box<T>` (куча, рекурсия), `Rc<T>`/`RefCell<T>` (один поток), `Arc<T>` + `Mutex<T>`/`RwLock<T>` (многопоточность; данные лежат *внутри* мьютекса), `Cow<'a, T>` (zero-copy клонирование по требованию).
* **Типы и Ошибки:** Нет `null` и исключений — используем `Option<T>` и `Result<T, E>` с оператором `?`. `match` проверяет исчерпываемость всех вариантов `enum`. Для ошибок в приложениях берём `anyhow`, в библиотеках — `thiserror`. Статическая диспетчеризация (`impl Trait` / мономорфизация) vs динамическая (`&dyn Trait` / vtable).
* **Многопоточность и Tokio:** `T: Send` (можно передать в другой поток), `T: Sync` (`&T` можно делить между потоками). `async fn` компилируется в **stackless конечный автомат** (`Future`), ленив до `.await` или `tokio::spawn`. Тяжёлый CPU-код выносим в `tokio::task::spawn_blocking` или `Rayon` (`par_iter`).
* **Web и БД (`Axum`, `Laravel Rust`, `SQLx`):** В `Axum` используем Extractors (`State<Arc<AppState>>`, `Path`, `Json`), middleware из `Tower` и zero-copy десериализацию `Serde`. **`SQLx`** проверяет синтаксис SQL и типы колонок во время `cargo build`. **`Laravel Rust`** объединяет DX Laravel (Inertia.js, Queues, детерминированные Durable Workflows с `run.do`/`run.sleep`) с безопасностью памяти и отсутствием GC в Rust.
* **Production & Wasm:** Rust идеально компилируется в компактный **WebAssembly** (`wasm-bindgen` для браузера/Edge) и нативные расширения (`napi-rs` для Node.js). Сборка в Docker ускоряется через **`cargo-chef`** и упаковывается в `distroless/static` (< 15 МБ).
