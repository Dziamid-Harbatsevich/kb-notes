---
title: "Алгебраические типы (Enum), Option/Result, Traits и Generics"
description: "В Rust нет классов и наследования. Моделирование предметной области строится на структурах (struct), алгебраических перечислениях (enum) и трейтах (trait) с исч"
tags: ["rust", "memory-ownership-types"]
tracked_components: ["rust"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Алгебраические типы (`Enum`), `Option`/`Result`, Traits и Generics

В Rust нет классов и наследования. Моделирование предметной области строится на **структурах (`struct`)**, **алгебраических перечислениях (`enum`)** и **трейтах (`trait`)** с исчерпывающей проверкой сопоставления с образцом (**Pattern Matching**).

---

## Алгебраические типы данных (`Enum`) и Pattern Matching

В отличие от `enum` в PHP 8.1+ или констант `iota` в Go, в Rust каждый вариант `enum` может нести **собственный набор типизированных данных** (Tagged Union):

```rust
enum PaymentEvent {
    Created { order_id: u64, amount_minor: i64 },
    Confirmed(String), // transaction_id
    Failed { reason: String, retryable: bool },
}

fn process_event(event: PaymentEvent) {
    // match обязан покрыть ВСЕ варианты enum — добавление нового варианта без обработки
    // вызовет ошибку компиляции во всех местах использования!
    match event {
        PaymentEvent::Created { order_id, amount_minor } => {
            println!("Order #{order_id}: {amount_minor}");
        }
        PaymentEvent::Confirmed(tx_id) => println!("Confirmed: {tx_id}"),
        PaymentEvent::Failed { reason, retryable: true } => println!("Retry: {reason}"),
        PaymentEvent::Failed { reason, retryable: false } => println!("Fatal: {reason}"),
    }
}
```

---

## Обработка отсутствия значений и ошибок: `Option<T>` и `Result<T, E>`

В Rust **нет `null` / `nil`** и **нет исключений (`try/catch`)**:
1. **`Option<T>` (`Some(T)` | `None`):** Заставляет явно обработать отсутствие значения до его использования.
2. **`Result<T, E>` (`Ok(T)` | `Err(E)`):** Представляет результат операции, которая может завершиться ошибкой.
3. **Оператор `?` (Try Operator):** Элегантная замена многословному `if err != nil { return err }` из Go — если результат `Err(e)`, оператор `?` автоматически конвертирует ошибку через трейт `From` и возвращает её из функции:

```rust
use std::fs;
use std::num::ParseIntError;

#[derive(Debug)]
enum ConfigError {
    Io(std::io::Error),
    Parse(ParseIntError),
}

impl From<std::io::Error> for ConfigError {
    fn from(err: std::io::Error) -> Self { Self::Io(err) }
}

impl From<ParseIntError> for ConfigError {
    fn from(err: ParseIntError) -> Self { Self::Parse(err) }
}

fn read_port(path: &str) -> Result<u16, ConfigError> {
    let content = fs::read_to_string(path)?; // Автоматически преобразует io::Error -> ConfigError
    let port: u16 = content.trim().parse()?;   // Автоматически преобразует ParseIntError -> ConfigError
    Ok(port)
}
```

* **В продакшн-экосистеме:** Для приложений используют крейт **`anyhow`** (`anyhow::Result<T>` с контекстом `.context("...")`), а для библиотек и доменных ошибок — **`thiserror`** (макрос `#[derive(Error)]`, избавляющий от ручного написания `impl From`).

---

## Traits vs Interfaces и Мономорфизация Дженериков

* **Трейты (`trait`):** Определяют общее поведение (аналог интерфейсов, но с поддержкой реализаций методов по умолчанию, ассоциированных типов и *Orphan Rule* — нельзя реализовать чужой трейт для чужого типа).
* **Статическая диспетчеризация (`impl Trait` / `<T: Trait>`):**
  * Компилятор выполняет **мономорфизацию** (генерирует отдельную специализированную машинную функцию под каждый конкретный тип `T`), позволяя применять **inlining** с нулевым оверхедом в рантайме (ценой увеличения размера бинарника и времени компиляции).
* **Динамическая диспетчеризация (`&dyn Trait` / `Box<dyn Trait>`):**
  * Использует таблицу виртуальных методов (**vtable** — аналог интерфейсов в Go) для хранения гетерогенных коллекций (например, `Vec<Box<dyn PaymentGateway>>`) с минимальным косвенным вызовом по указателю.

---

## Замыкания (`Fn`, `FnMut`, `FnOnce`) и Ленивые итераторы

Компилятор автоматически реализует для каждого замыкания один или несколько трейтов в зависимости от того, как оно использует переменные из внешнего окружения:
1. **`FnOnce`:** Поглощает захваченную переменную по значению (перемещает внутрь себя) — такое замыкание можно вызвать **только один раз**.
2. **`FnMut`:** Захватывает переменные по изменяемой ссылке (`&mut T`) — может изменять внешнее состояние при каждом вызове.
3. **`Fn`:** Захватывает переменные только по неизменяемой ссылке (`&T`) — безопасно для одновременного вызова из разных потоков.

* **Zero-Cost Итераторы:** Цепочки `.iter().filter(...).map(...).take(10).collect::<Vec<_>>()` являются **ленивыми** (не выполняют работу до вызова терминального метода `.collect()` / `.sum()`) и не создают промежуточных массивов, разворачиваясь компилятором в один оптимальный машинный цикл с устранением проверок границ массива (bounds-check elimination).

---

## Современный Rust (2024 Edition / 1.100.1): `let chains`, `AsyncFn` и `LazyLock`

* **Цепочки `let` (`let chains`):** Объединяют несколько проверок `if let` и булевых условий через `&&` без многоуровневой лесенки вложенности:
  ```rust
  if let Some(user) = find_user(id) && let Some(email) = &user.email && user.is_active {
      send_notification(email);
  }
  ```
* **Нативные `async` замыкания (`AsyncFn`, `AsyncFnMut`, `AsyncFnOnce`):** Позволяют передавать асинхронные коллбэки (`async |req| { ... }`), способные безопасно заимствовать ссылки из окружения через `.await` без ручного боксирования.
* **Точный контроль захвата времени жизни (`+ use<...>`):** В возвращаемых типах `impl Trait` синтаксис `+ use<'a, T>` явно указывает компилятору, какие именно дженерики и времена жизни захватывает возвращаемый непрозрачный тип.
* **`std::sync::LazyLock<T>`:** Встроенная в стандартную библиотеку потокобезопасная ленивая инициализация глобальных структур и конфигураций без внешних крейтов `once_cell` или `lazy_static`.
