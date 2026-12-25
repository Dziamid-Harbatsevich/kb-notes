---
title: "Security (OWASP Top 10) and Testing"
description: "Web application security in PHP based on OWASP Top 10: native PDO Prepared Statements, XSS context-aware escaping and CSP, CSRF SameSite/tokens, IDOR/BOLA, Argon2id, Passkeys/WebAuthn, and JWT rotation."
tags: ["php", "api", "security"]
tracked_components: ["php"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Security (OWASP Top 10) and Testing

## Web Application Security in PHP (OWASP Top 10)

Security questions drawn from the [OWASP Top 10](https://owasp.org) appear regularly in Mid-level and Senior interviews—especially for fintech, e-commerce, and B2B platforms.

---

### Defending Against SQL Injection: Database-Protocol-Level PDO

**SQL Injection (SQLi)** occurs when untrusted user input is concatenated into a SQL string and parsed by the database engine as executable SQL syntax.

#### How Prepared Statements Work
1. **Phase 1 (`PREPARE`):** The application sends a parameterized query template (`SELECT * FROM users WHERE email = ?`) to the database. The engine parses syntax, verifies permissions, builds the parse tree, and compiles an execution plan **before receiving any parameter values**.
2. **Phase 2 (`EXECUTE`):** Parameter values travel in a separate binary packet. The database binds them strictly as data literals inside the precompiled plan—altering SQL structure at this stage is **physically impossible**.

#### Emulated vs Native Prepared Statements (`PDO::ATTR_EMULATE_PREPARES`)
By default, `pdo_mysql` enables client-side emulation (`PDO::ATTR_EMULATE_PREPARES => true`): PHP escapes parameters itself and interpolates the final SQL string before sending it to MySQL.

* **Why You Must Disable Emulation (`PDO::ATTR_EMULATE_PREPARES => false`):**
  * Separates query structure from parameter values at the binary wire protocol level (eliminating rare escaping bypasses involving exotic character sets like GBK).
  * Returns strict native PHP types (`int`, `float`, `bool`, `null`) instead of coercing every column to `string`.
  * Allows reusing the compiled execution plan across repeated `execute()` calls inside loops.

```php
<?php

$pdo = new PDO(
    'mysql:host=db;dbname=app;charset=utf8mb4',
    'user',
    'pass',
    [
        PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES   => false, // Enforce native Prepared Statements!
    ]
);

$stmt = $pdo->prepare('SELECT id, email FROM users WHERE status = :status LIMIT :limit');
$stmt->execute(['status' => 'active', 'limit' => 10]);
```

* **Important Interview Caveat:** Prepared statements protect **only literal values** (`WHERE col = ?`); they cannot parameterize table names, column identifiers, or sort directions (`ORDER BY ?`). For dynamic `ORDER BY` clauses, always enforce a strict allowlist (`match` or `in_array(..., true)`) paired with PHP 8.6's `\SortDirection` enum.

---

### XSS, CSRF, and IDOR (Broken Object Level Authorization)

#### XSS (Cross-Site Scripting)
Injecting malicious JavaScript into pages rendered for other users (Stored XSS, Reflected XSS, DOM-based XSS), enabling attackers to exfiltrate tokens from `localStorage`, forge user actions, or hijack sessions.

* **Context-Aware Escaping:**
  * Modern template engines (**Twig**, **Blade**) auto-escape HTML output by default (`{{ $userInput }}` invokes `htmlspecialchars($val, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8')`).
  * **Trap:** Standard HTML escaping **does not protect** values interpolated inside `href="javascript:..."`, `<script>` tags, or inline CSS styles. When embedding JSON inside HTML, encode with `json_encode($data, JSON_HEX_TAG | JSON_HEX_APOS | JSON_HEX_AMP | JSON_HEX_QUOT)`.
* **Content Security Policy (CSP):** HTTP response header restricting allowed script, style, and frame origins while blocking inline script execution (`<script>alert(1)</script>`):
  ```http
  Content-Security-Policy: default-src 'self'; script-src 'self' 'nonce-rAnd0m123'; object-src 'none'; base-uri 'self';
  ```

#### CSRF (Cross-Site Request Forgery)
An attack where a malicious third-party site tricks an authenticated user's browser into issuing forged state-changing requests (e.g., transferring funds or changing an email address) because browsers **automatically attach session cookies** to cross-site requests.

* **Defense in Depth:**
  1. **`SameSite` Cookie Attribute:**
     * `SameSite=Strict` — cookie is never sent on any cross-site request (even top-level link navigations).
     * `SameSite=Lax` (modern browser default) — cookie is sent only on safe top-level `GET` navigations while blocked on cross-site `POST`/`PUT`/`DELETE` forms and `fetch` calls.
  2. **Synchronizer Token Pattern (CSRF Tokens):** Generate a cryptographically random per-session token (`bin2hex(random_bytes(32))`) and verify it via constant-time comparison `hash_equals($sessionToken, $requestToken)` (preventing timing attacks).
  3. **Custom Request Headers for SPAs / APIs:** Require headers like `X-Requested-With` or `Authorization: Bearer ...`—browsers prevent third-party origins from sending custom headers without explicit CORS Preflight (`OPTIONS`) approval.

#### IDOR (Insecure Direct Object Reference / BOLA — Broken Object Level Authorization)
Vulnerability #1 in the [OWASP API Security Top 10](https://owasp.org): a user modifies an object identifier in the URL or payload (`GET /api/invoices/1045` -> `GET /api/invoices/1046`) and accesses another user's record because the server verified authentication ("user is logged in") but omitted **object-level authorization** ("does this invoice belong to the current user?").

* **Mitigations in PHP:**
  * Enforce **Symfony Voters** or **Laravel Policies** on every resource access (`$this->denyAccessUnlessGranted('VIEW', $invoice)`).
  * Scope SQL queries directly to the authenticated owner (`WHERE id = :invoiceId AND owner_id = :currentUserId`).
  * Use unpredictable **UUIDv4 / UUIDv7** identifiers instead of sequential `1, 2, 3` integers (hinders enumeration, though it **never replaces** authorization checks!).

---

### Secure Password Storage: Argon2id and Bcrypt

Never hash passwords with fast cryptographic hash functions (`MD5`, `SHA-1`, `SHA-256`, `SHA-512`)—modern GPUs compute billions of hashes per second. Use purpose-built slow password hashing algorithms with automatic cryptographically random salts.

* **Argon2id (OWASP Recommended Standard):** Winner of the Password Hashing Competition. Combines GPU/ASIC resistance via configurable RAM hardness (*memory-hard*) with protection against side-channel timing attacks.
* **Bcrypt (`PASSWORD_BCRYPT`):** Battle-tested algorithm enabled by default across PHP builds, though weaker against custom hardware attacks (FPGA/ASIC) due to its tiny 4 KB memory footprint.

```php
<?php

// 1. Hashing on registration (Argon2id with explicit cost parameters)
$hash = password_hash($plainPassword, PASSWORD_ARGON2ID, [
    'memory_cost' => 65536, // 64 MB RAM
    'time_cost'   => 4,     // 4 iterations
    'threads'     => 1,
]);

// 2. Login verification & transparent hash upgrading (Rehashing)
if (password_verify($inputPassword, user->passwordHash)) {
    // Rehash transparently if Argon2id cost parameters increased or migrating from legacy Bcrypt
    if (password_needs_rehash($user->passwordHash, PASSWORD_ARGON2ID, ['memory_cost' => 65536, 'time_cost' => 4])) {
        $user->passwordHash = password_hash($inputPassword, PASSWORD_ARGON2ID, [
            'memory_cost' => 65536,
            'time_cost'   => 4,
        ]);
        // Persist updated hash to database
    }
}
```

#### Modern Passwordless Alternative: Passkeys and WebAuthn (FIDO2)

Security interviews increasingly cover passwordless authentication (**Passkeys / WebAuthn**), which eliminates phishing and credential-stuffing attacks:

* **How It Works:** Instead of transmitting a shared secret (password) to the server, the user's device (phone, laptop with Touch ID / Windows Hello, or hardware YubiKey) generates an asymmetric public/private key pair.
* **What the PHP Backend Stores:** Only `credential_id`, the user's **public key**, and a signature counter (`sign_count` to detect cloned authenticators). The private key never leaves the device's hardware secure element (Secure Enclave / TPM).
* **Phishing Resistance:** The browser cryptographically binds the challenge signature to the exact relying party domain (`rpId`, e.g., `example.com`)—a lookalike phishing domain cannot replay or intercept valid assertions. Implemented in PHP via **`web-auth/webauthn-lib`** (and native Laravel/Symfony bundles).

---

### JWT vs Session-Based Authentication

One of the most common architectural debates in interviews is choosing between stateful sessions and stateless tokens for web apps and microservices.

| Dimension | Session-Based (Stateful) | JWT — JSON Web Token (Stateless) |
| :--- | :--- | :--- |
| **Where State Lives** | On the server (Redis, Memcached, DB); client holds only `session_id` inside an `HttpOnly` cookie. | Self-contained inside the token on the client (signed with server key `HS256` / `RS256`). |
| **Infrastructure Load** | Requires a session store lookup (Redis) on every HTTP request. | Zero DB/Redis lookup needed to verify signature (ideal for API Gateways and microservices). |
| **Instant Revocation (Logout / Ban)** | **Trivial:** delete the session key in Redis—the user is logged out everywhere immediately. | **JWT's Primary Weakness:** valid until `exp` expires; the server cannot revoke issued tokens without extra state. |
| **Payload Size** | Tiny (~32-byte session ID). | Larger (hundreds of bytes to kilobytes with rich claims/roles). |
| **XSS / CSRF Posture** | Protected from JS theft (XSS) when `HttpOnly + Secure + SameSite=Lax/Strict`, requires CSRF protection. | Vulnerable to XSS if stored in `localStorage`; protected from XSS in `HttpOnly` cookies, requiring CSRF protection. |

#### How Production Systems Solve JWT Revocation
1. **Short-Lived Access Token + Long-Lived Refresh Token Pair:**
   * **Access Token** expires quickly (**5–15 minutes**) and travels in the `Authorization: Bearer ...` header.
   * **Refresh Token** lives longer (**7–30 days**), stored in an `HttpOnly; Secure; SameSite=Strict` cookie (scoped to `Path=/api/auth/refresh`) and persisted in DB/Redis.
2. **Refresh Token Rotation + Reuse Detection:**
   * Every Refresh Token is **single-use**. Refreshing marks the old token spent and issues a new `(Access + New Refresh)` pair.
   * **Theft Detection:** If an attacker steals a Refresh Token and replays a previously consumed token, the server detects compromise of the entire **Token Family**, immediately revokes all Refresh Tokens for that user, and terminates active sessions.
3. **Redis Denylist / Blacklist:** For urgent revocations (password reset, account suspension), record the token's `jti` (JWT ID) in Redis with a TTL matching the Access Token's remaining lifetime.
