---
title: "net/http, Middleware Chains, and Streaming JSON (json.NewDecoder / json/v2)"
description: "Go's standard library (net/http) includes a high-performance HTTP/1.1 and HTTP/2 server with Go 1.22+ method/path routing, decorator middleware, and streaming JSON."
tags: ["go", "microservices", "net-microservices"]
tracked_components: ["go"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# `net/http`, Middleware Chains, and Streaming JSON (`json.NewDecoder` / `json/v2`)

Unlike PHP—which relies on Nginx + PHP-FPM + a web framework for routing and HTTP handling—Go's standard library (`net/http`) includes a built-in, high-performance HTTP/1.1 and HTTP/2 server with native pattern-based routing out of the box.

---

## Modern `http.NewServeMux` Routing (Go 1.22+)

Starting in Go 1.22, the standard `http.ServeMux` multiplexer supports HTTP method matching, path parameters (`{id}`), and wildcards (`{path...}`) without third-party routers (though lightweight routers like `chi` or `echo` remain popular for complex middleware groups and OpenAPI tooling):

```go no-verify
mux := http.NewServeMux()

// Explicit HTTP method and path parameter matching
mux.HandleFunc("GET /api/v1/products/{id}", env.GetProductHandler)
mux.HandleFunc("POST /api/v1/products", env.CreateProductHandler)

// Extracting the path parameter inside a handler:
// idStr := r.PathValue("id")
```

* **Mandatory Production `http.Server` Timeouts:** Never use `http.ListenAndServe(":8080", mux)` without configuring an explicit `http.Server`—by default it sets **no timeouts**, leaving the service vulnerable to **Slowloris** attacks:
  * `ReadHeaderTimeout: 3 * time.Second` — defends against slow header trickle attacks.
  * `ReadTimeout: 10 * time.Second` — maximum time to read the entire request (headers + body).
  * `WriteTimeout: 15 * time.Second` — maximum time to write the response.
  * `IdleTimeout: 60 * time.Second` — maximum Keep-Alive idle connection duration.

---

## Middleware Architecture in Go (`func(http.Handler) http.Handler`)

Middleware in Go follows the classic **Decorator** pattern over the `http.Handler` interface:

```go
package middleware

import (
	"log/slog"
	"net/http"
	"runtime/debug"
)

// Recovery catches panics inside an HTTP goroutine so a single handler crash cannot take down the process
func Recovery(logger *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			defer func() {
				if rec := recover(); rec != nil {
					logger.Error("http handler panic recovered",
						slog.Any("panic", rec),
						slog.String("path", r.URL.Path),
						slog.String("stack", string(debug.Stack())),
					)
					w.Header().Set("Content-Type", "application/problem+json")
					w.WriteHeader(http.StatusInternalServerError)
					_, _ = w.Write([]byte(`{"title":"Internal Server Error","status":500}`))
				}
			}()

			next.ServeHTTP(w, r)
		})
	}
}
```

* **Wrapping Order (Onion Model):** `Recovery(RequestID(Logging(Auth(mux))))` — `Recovery` must always sit on the outermost layer so it catches panics thrown in any inner middleware or handler.

---

## Streaming JSON Decoding and `encoding/json/v2`

1. **`json.NewDecoder(r.Body)` vs `json.Unmarshal(bytes)`:**
   * `io.ReadAll(r.Body)` + `json.Unmarshal` buffers the entire HTTP request body into an intermediate `[]byte` slice on the heap.
   * `json.NewDecoder(r.Body).Decode(&dst)` decodes JSON incrementally directly from the network socket stream.
2. **Defending Against Memory Exhaustion and Unknown Fields:**
   ```go
   // Cap maximum incoming request body size (e.g., 1 MB)
   r.Body = http.MaxBytesReader(w, r.Body, 1<<20)

   dec := json.NewDecoder(r.Body)
   dec.DisallowUnknownFields() // Reject unexpected fields in incoming JSON payloads
   if err := dec.Decode(&req); err != nil {
       // Handle syntax errors or *http.MaxBytesError payload limit violations
   }
   ```
3. **Modern JSON Capabilities in Go 1.24+ (`omitzero` and `encoding/json/v2`):**
   * The `omitzero` struct tag (Go 1.24+) properly omits zero-valued structs during marshaling (such as an empty `time.Time{}`), solving a long-standing limitation of `omitempty`.
   * The new **`encoding/json/v2`** package (experimental in Go 1.25+) dramatically accelerates unmarshaling (3–10x faster by avoiding intermediate buffered scanning) and enforces stricter defaults for empty slices (serializing a `nil` slice as `[]` rather than `null`).

