---
title: "'What will happen in this code?' Puzzles and Go Blitz Cheatsheet"
description: "Up to 40% of Go technical interviews feature short code snippets asking 'What will this program output or what goes wrong?'. Essential traps and a 15-minute pre-interview digest."
tags: ["go", "microservices", "production-practice"]
tracked_components: ["go", "redis"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# "What will happen in this code?" Puzzles and Go Blitz Cheatsheet

Up to 40% of Go technical interviews revolve around short code snippets asking **"What will this program output / what goes wrong here?"**. Below are the classic Go traps alongside a 15-minute pre-interview blitz digest.

---

## "What will happen in this code?" Puzzles (Go Traps)

### 1. `defer` Trap and Argument Evaluation
```go no-verify
func main() {
	x := 10
	defer fmt.Println("A:", x) // defer arguments are evaluated AT THE MOMENT defer IS DECLARED!
	defer func() {
		fmt.Println("B:", x) // Closure captures variable x by reference!
	}()
	x = 20
}
```
* **Output:** First `B: 20`, then `A: 10` (LIFO call stack + immediate argument evaluation for `A` vs reference capture in closure `B`).

### 2. `append` and Shared Backing Array Trap
```go no-verify
func main() {
	a := make(int, 0, 4)
	a = append(a, 1, 2, 3)
	b := append(a, 4)
	c := append(a, 5)
	fmt.Println(b, c)
}
```
* **Output:** `[1 2 3 5] [1 2 3 5]`! Slice `a` has length `3` and capacity `4`. Both `append(a, ...)` calls see the same free 4th slot in the shared backing array, so the second `append` overwrites `4` with `5`.

### 3. Unbuffered Channel Deadlock Trap
```go no-verify
func main() {
	ch := make(chan int)
	ch <- 1
	fmt.Println(<-ch)
}
```
* **Result:** **`fatal error: all goroutines are asleep - deadlock!`**. An unbuffered channel blocks the `main` goroutine on `ch <- 1` waiting for a receiver, which sits on the next line and can never be reached.

### 4. `typed nil` Inside an `error` Interface Trap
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
* **Output:** `false`. `getErr()` returns an `error` interface whose type descriptor `tab = *MyErr` (non-`nil`) and data pointer `data = nil`. An interface equals `nil` only when both fields are `nil`.

### 5. `Type Assertion` on a Defined Type Trap
```go no-verify
type UserID int

func main() {
	var v any = 42
	id := v.(UserID)
	fmt.Println(id)
}
```
* **Result:** **`panic: interface conversion: interface {} is int, not main.UserID`**. Type assertion `v.(T)` checks for an exact dynamic type match (`int != UserID`). Use the safe comma-ok assertion `num, ok := v.(int)` followed by an explicit type conversion `UserID(num)`.

### 6. `nil` Map vs `nil` Slice Trap
```go
func main() {
	var s []int
	s = append(s, 1) // Works! append grows a nil slice safely

	var m map[string]int
	_ = m["missing"] // Works! Reading from a nil map returns the zero value (0)
	m["key"] = 1     // PANIC! Writing to a nil map is forbidden
}
```

### 7. Mutating a Struct Field Inside a `map` Trap
```go no-verify
type User struct{ Age int }

func main() {
	m := map[string]User{"alex": {Age: 30}}
	m["alex"].Age = 31 // Compile error: cannot assign to struct field m["alex"].Age in map
}
```
* **Why:** Map elements are unaddressable because bucket evacuation during map growth relocates entries in memory. Store pointers (`map[string]*User`) or reassign the entire struct value.

### 8. `panic` Inside a Child Goroutine Trap
```go no-verify
func main() {
	defer func() { recover() }()
	go func() {
		panic("boom")
	}()
	time.Sleep(time.Second)
}
```
* **Result:** **The entire process crashes with an unrecovered panic!** `recover()` catches panics **only within the exact same goroutine** in which `defer` was registered.

---

## Go Pre-Interview Blitz Cheatsheet (15-Minute Digest)

* **Memory & GC:** Goroutine stacks start at **2 KB** (dynamic); `Escape Analysis` moves variables to the heap when returning a pointer, boxing into an interface, or capturing in an escaping closure. GC is a concurrent **Tri-Color Mark-and-Sweep** collector (STW < 0.5 ms); always set **`GOMEMLIMIT`** (~85–90% of pod memory limit) in Kubernetes. Go 1.24+ provides **`weak.Pointer`** and `runtime.AddCleanup`.
* **GMP Scheduler:** `G` (goroutine), `M` (OS thread), `P` (logical processor, count = `GOMAXPROCS`). Network I/O never blocks OS threads `M` thanks to `netpoller` (`epoll`/`kqueue`). Load balancing uses **Work Stealing** (stealing half of a peer `P`'s local queue); tight CPU loops are preempted via `sysmon` (`SIGURG`).
* **Data Structures:** `slice` is a 24-byte header (`ptr, len, cap`); use `s[a:b:c]` to prevent overwriting a shared backing array. Go 1.24+ `map` uses **Swiss Tables**; iteration order is randomized; writing to a `nil map` panics; concurrent map writes trigger `fatal error`. `len(str)` counts UTF-8 bytes, while `range str` yields `rune` (`int32`) code points.
* **OOP & Errors:** Instead of inheritance, Go uses **Struct Embedding** and implicit interfaces (*"Accept interfaces, return structs"*, defined on the consumer side). Wrap errors with `fmt.Errorf("...: %w", err)` and inspect chains with `errors.Is` / `errors.As`.
* **Channels & `sync`:** Reading from a closed channel is non-blocking (`zero, false`), sending or double-closing triggers a **panic**, and sending/receiving on a `nil` channel **blocks forever**. Avoid `time.After` inside infinite `for/select` loops. Use `sync.RWMutex` for read-heavy caches and `singleflight.Group` to collapse Cache Stampedes.
* **Production & Databases:** Configure `SetMaxOpenConns`, `SetMaxIdleConns`, and `SetConnMaxLifetime` on `*sql.DB`; always place `defer rows.Close()` after `if err != nil` and use `defer tx.Rollback()`. Always configure timeouts on `http.Server` and `http.Client`. Build static binaries with `CGO_ENABLED=0 -ldflags="-w -s"` into `distroless/static` (< 20 MB), shut down via `signal.NotifyContext` (`SIGTERM`), and run CI tests with **`go test -race`**.
