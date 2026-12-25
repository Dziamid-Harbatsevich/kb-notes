---
title: "Задачи «What will happen in this code?» и Блиц-шпаргалка по Go"
description: "На собеседованиях по Go до 40% технической части занимают короткие фрагменты кода с вопросом «Что выведет эта программа / что здесь пойдёт не так?». Ниже собран"
tags: ["go", "microservices", "production-practice"]
tracked_components: ["go", "redis"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Задачи «What will happen in this code?» и Блиц-шпаргалка по Go

На собеседованиях по Go до 40% технической части занимают короткие фрагменты кода с вопросом **«Что выведет эта программа / что здесь пойдёт не так?»**. Ниже собраны главные ловушки языка и 15-минутный дайджест перед интервью.

---

## Задачи «What will happen in this code?» (Ловушки Go)

### 1. Ловушка `defer` и вычисление аргументов
```go no-verify
func main() {
	x := 10
	defer fmt.Println("A:", x) // Аргументы defer вычисляются В МОМЕНТ ОБЪЯВЛЕНИЯ defer!
	defer func() {
		fmt.Println("B:", x) // Замыкание захватывает переменную x по ссылке!
	}()
	x = 20
}
```
* **Что выведет:** Сначала `B: 20`, затем `A: 10` (стек LIFO + немедленное вычисление аргументов `A` vs захват по ссылке в замыкании `B`).

### 2. Ловушка `append` и общего базового массива
```go no-verify
func main() {
	a := make([]int, 0, 4)
	a = append(a, 1, 2, 3)
	b := append(a, 4)
	c := append(a, 5)
	fmt.Println(b, c)
}
```
* **Что выведет:** `[1 2 3 5] [1 2 3 5]`! У слайса `a` длина `3`, а вместимость `4`. Оба вызова `append(a, ...)` видят свободный 4-й слот в одном базовом массиве, поэтому второй вызов перезаписывает `4` на `5`.

### 3. Ловушка небуферизованного канала и Deadlock
```go no-verify
func main() {
	ch := make(chan int)
	ch <- 1
	fmt.Println(<-ch)
}
```
* **Что произойдёт:** **`fatal error: all goroutines are asleep - deadlock!`**. Небуферизованный канал блокирует `main`-горутину на строке `ch <- 1` в ожидании читателя, который находится строкой ниже и никогда не запустится.

### 4. Ловушка `typed nil` в интерфейсе `error`
```go no-verify
type MyErr struct{}
func (e *MyErr) Error() string { return "fail" }

func getErr() error {
	var p *MyErr = nil
	return p
}

func main() {
	fmt.Println(getErr() == nil)
}
```
* **Что выведет:** `false`. Возвращается интерфейс `error`, у которого поле типа `tab = *MyErr` (не `nil`), а поле значения `data = nil`. Интерфейс равен `nil` только когда оба поля `nil`.

### 5. Ловушка `Type Assertion` с производным типом
```go no-verify
type UserID int

func main() {
	var v any = 42
	id := v.(UserID)
	fmt.Println(id)
}
```
* **Что произойдёт:** **`panic: interface conversion: interface {} is int, not main.UserID`**. Утверждение типа `v.(T)` требует точного совпадения динамического типа (`int != UserID`). Нужна безопасная форма `num, ok := v.(int)` и конвертация `UserID(num)`.

### 6. Ловушка `nil` map и `nil` slice
```go
func main() {
	var s []int
	s = append(s, 1) // Работает! append умеет расширять nil-слайс

	var m map[string]int
	_ = m["missing"] // Работает! Чтение из nil map возвращает zero-value (0)
	m["key"] = 1     // PANIC! Запись в nil map запрещена
}
```

### 7. Ловушка модификации поля структуры внутри `map`
```go no-verify
type User struct{ Age int }

func main() {
	m := map[string]User{"alex": {Age: 30}}
	m["alex"].Age = 31 // Ошибка компиляции: cannot assign to struct field m["alex"].Age in map
}
```
* **Почему:** Элементы `map` неадресуемы, так как при росте карты и эвакуации бакетов их адреса в памяти меняются. Нужно использовать `map[string]*User` или присваивать структуру целиком.

### 8. Ловушка `panic` внутри дочерней горутины
```go no-verify
func main() {
	defer func() { recover() }()
	go func() {
		panic("boom")
	}()
	time.Sleep(time.Second)
}
```
* **Что произойдёт:** **Процесс упадёт с паникой!** `recover()` перехватывает панику **только внутри той же самой горутины**, в которой был объявлен `defer`.

---

## Блиц-шпаргалка по Go перед собеседованием (Дайджест за 15 минут)

* **Память и Сборка:** Стек горутины стартует с **2 КБ** (динамический); `Escape Analysis` отправляет переменные в кучу при возврате указателя, приведении к интерфейсу или захвате замыканием. GC — параллельный **Tri-Color Mark-and-Sweep** (STW < 0.5 мс); в Kubernetes всегда ставим **`GOMEMLIMIT`** (~85–90% от лимита пода). В Go 1.24+ есть слабые указатели **`weak.Pointer`** и `runtime.AddCleanup`.
* **Планировщик GMP:** `G` (горутина), `M` (OS thread), `P` (процессор, кол-во = `GOMAXPROCS`). Сетевой I/O не блокирует поток `M` благодаря `netpoller` (`epoll`/`kqueue`). Балансировка через **Work Stealing** (кража половины очереди у соседа); зависшие в CPU-циклах горутины прерываются через `sysmon` (`SIGURG`).
* **Структуры данных:** `slice` = 24 байта (`ptr, len, cap`); используйте `s[a:b:c]` против перезаписи базового массива. `map` в Go 1.24+ работает на **Swiss Tables**; порядок итерации случайный; запись в `nil map` -> паника; конкурентный доступ -> `fatal error`. `len(str)` считает байты UTF-8, `range str` итерирует `rune` (`int32`).
* **ООП и Ошибки:** Вместо наследования — **Struct Embedding** и неявные интерфейсы (*«Accept interfaces, return structs»*, интерфейс объявляется у потребителя). Ошибки оборачиваем через `fmt.Errorf("...: %w", err)` и проверяем через `errors.Is` / `errors.As`.
* **Каналы и `sync`:** Чтение из закрытого канала не блокируется (`zero, false`), запись и повторное закрытие -> **паника**; запись/чтение в `nil`-канал -> **вечный блок**. Не используйте `time.After` внутри бесконечного `for/select`. Для кэшей read-heavy -> `sync.RWMutex`, для схлопывания Cache Stampede -> `singleflight.Group`.
* **Production и БД:** В `*sql.DB` настраиваем `SetMaxOpenConns`, `SetMaxIdleConns`, `SetConnMaxLifetime`; всегда пишем `defer rows.Close()` после `if err != nil` и `defer tx.Rollback()`. Обязательно задаём таймауты у `http.Server` и `http.Client`. Собираем бинарник с `CGO_ENABLED=0 -ldflags="-w -s"` в `distroless/static` (< 20 МБ), останавливаем по `signal.NotifyContext` (`SIGTERM`), тестируем с **`go test -race`**.
