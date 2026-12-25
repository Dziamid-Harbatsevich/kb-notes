---
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
title: "OOP Under the Hood in Zend Engine: zend_class_entry, zend_object, LSB, and Traits"
description: "Internal class and object layout in PHP 8.x: zend_class_entry, zend_object (O(1) offset-based property access), Late Static Binding (static::), Traits, and Reflection."
tags: [php, zend-engine, oop, zend-object, late-static-binding, traits, reflection]
tracked_components: ["php"]
---

# OOP Under the Hood in Zend Engine: `zend_class_entry`, `zend_object`, and LSB

In PHP 7+, the object model migrated completely away from slow per-object hash tables to **direct memory offset addressing (`offset-based layout`)**, closely resembling C++ and Java. Understanding how a class (`zend_class_entry`) maps to an object instance (`zend_object`) explains typed property lookup speed, Late Static Binding (`static::`), and trait flattening.

---

## 1. `zend_class_entry` vs. `zend_object`

Inside Zend Engine memory, type metadata and instance state are strictly separated:

```text
  zend_class_entry (in SHM OPcache)             zend_object (on request heap, emalloc)
+-----------------------------------+         +---------------------------------------+

| name: "App\Domain\Order"          |◄────────| ce (pointer to zend_class_entry)      |
| parent: *zend_class_entry         |         | gc: refcount = 1, type_info           |
| function_table (HashTable)        |         | handle: uint32_t (ID in EG(objects_store))|
| properties_info (HashTable)       |         | handlers: *zend_object_handlers       |
| default_properties_table[]        |         +---------------------------------------+
| default_static_members_table[]    |         | properties_table (zval)   ◄── id    |
+-----------------------------------+         | properties_table (zval)   ◄── total |

                                              | properties_table (zval)   ◄── status|
                                              | dynamic_properties: *HashTable (NULL) |
                                              +---------------------------------------+
```

### Key Memory Optimizations in PHP 7/8
1. **Object Properties Are a C `zval[]` Array, Not a `HashTable`:** Declared class properties (`public int $id`, `private string $status`) receive a fixed numeric slot index (`offset 0, 1, 2...`) in `properties_info` at compile time. Accessing `$order->total` compiles to `FETCH_OBJ_R`, which caches the offset in a **Polymorphic Inline Cache (`RUN_TIME_CACHE`)** on first hit and thereafter reads the `zval` directly at `(char*)obj + offset` in **1 CPU instruction**.
2. **Single Contiguous Allocation (`zend_object` + `properties_table`):** On `new Order()`, ZendMM allocates **one contiguous memory block** holding both the `zend_object` header and its declared property array (`properties_table[]`).
3. **Dynamic Properties (`#[AllowDynamicProperties]`):** The `HashTable *properties` pointer inside `zend_object` starts as `NULL` (consuming zero heap memory). A hash table is allocated only if an undeclared property is assigned dynamically (deprecated in PHP 8.2+, becoming an `Error` in PHP 9.0 unless annotated with `#[AllowDynamicProperties]`).

---

## 2. Method Dispatch & Polymorphism (`ZEND_INIT_METHOD_CALL`)

Unlike C++ (which dispatches virtual methods via vtable index), every `zend_class_entry` in PHP maintains its own **`function_table` (`HashTable`)**:
* On inheritance (`class B extends A`), Zend Engine copies `zend_function*` pointers from `A->function_table` into `B->function_table` during class linking (incrementing function refcounts), while overridden methods overwrite the corresponding slots in the child table.
* **Dispatch Caching (`RUN_TIME_CACHE`):** To avoid hashing method names on every loop iteration, `INIT_METHOD_CALL` caches the `(zend_class_entry*, zend_function*)` pair in the opcode's runtime cache slot. Whenever the target object's class matches on subsequent calls (monomorphic call site), the hash lookup is skipped entirely.
* **Magic `__call` / `__callStatic`:** Invoked only as a fallback when lookup in `function_table` returns `NULL` (making magic method calls 5–10x slower than direct method calls).

---

## 3. Late Static Binding (`static::` vs `self::`)

Standard `self::` and `parent::` resolve **statically at compile time**—bound permanently to the class in which the code is lexically written.

**Late Static Binding (`static::`)** resolves dynamically at runtime via the **`called_scope`** field stored in the active call frame (`zend_execute_data`):

```php
abstract class BaseModel
{
    protected static string $table = 'base';

    public static function getTableSelf(): string
    {
        return self::$table; // Always BaseModel::$table ('base')
    }

    public static function getTableStatic(): string
    {
        return static::$table; // Reads EG(current_execute_data)->called_scope
    }
}

final class User extends BaseModel
{
    protected static string $table = 'users';
}

echo User::getTableSelf();   // 'base'
echo User::getTableStatic(); // 'users'
```

### Primary `static::` Trap — Forwarding vs Non-Forwarding Calls
Propagating `called_scope` down a call chain depends on whether a call is **forwarding**:
* **Forwarding calls** (`self::foo()`, `parent::foo()`, `static::foo()`, `forward_static_call()`): preserve the incoming `called_scope` (`User`).
* **Non-forwarding calls** (explicitly naming a class `BaseModel::foo()` or invoking on an instance `$otherObj->foo()`): **overwrite `called_scope`** with `BaseModel` (or `$otherObj`'s class), breaking Late Static Binding propagation.

---

## 4. How `Traits` Work at the Compiler Level

In Zend Engine, **traits do not exist at runtime as independent inheritance entities**—they are a **compiler-assisted copy-paste mechanism (`flattening`)** applied when building `zend_class_entry`:

1. When a class declares `use Loggable;`, the engine copies methods and properties from the trait's `zend_class_entry` directly into the host class's `function_table` and `properties_info`.
2. **Method Precedence Order (Highest to Lowest):**
   $$\text{Host Class Methods} > \text{Trait Methods} > \text{Parent Class Methods (extends)}$$
   *(Trait methods override inherited parent methods, and methods defined directly on the host class override trait methods).*
3. **Conflict Resolution:** When two traits define methods with identical names, the compiler requires explicit `insteadof` resolution (otherwise `Fatal error: Trait method ... has not been applied`). The `as` operator does not rename a method—it **adds a second alias** in `function_table` while keeping the original method active.
4. **Static Properties & Static Variables in Traits:** Every class using a trait receives its **own isolated copy** of the trait's `static` properties and `static` local variables inside trait methods.

---

## 5. `Reflection` & PHP 8 Attributes: Production Cost

* **Reflection API (`ReflectionClass`, `ReflectionMethod`):** Allocates wrapper objects and arrays around internal `zend_class_entry` and `zend_function` structures on the request heap (`emalloc`). Calling Reflection heavily on every HTTP request in PHP-FPM without metadata caching causes measurable CPU and RAM overhead.
* **Laziness of PHP 8 Attributes (`#[Route(...)]`):** Unlike PHPDoc comment parsers, native attributes compile into AST structures inside OPcache SHM. Until `$reflection->getAttributes()` and `$attr->newInstance()` are called, **the attribute class is never instantiated** and consumes zero request heap memory.

::: tip Highload Architectural Rule
In DI containers, routers, serializers, and ORMs, run Reflection **strictly during build/cache warmup (`cache:warmup`)** or worker startup (RoadRunner/FrankenPHP/Swoole), compiling metadata into plain PHP code (generated factories/mappers) cached in OPcache SHM.
:::

---

## 6. Self-Check Mini-Blitz

::: details 1. Why can't a `readonly` property in PHP 8.1+ be re-initialized even inside the same class, and how does PHP track initialization?
Each declared property in `zend_property_info` carries the `ZEND_ACC_READONLY` flag. While uninitialized, its slot `properties_table[offset]` holds the special internal sentinel **`IS_UNDEF`** (not `null`!). On first write, `IS_UNDEF` is replaced with the assigned `zval`; on any subsequent write attempt, the engine sees the slot is no longer `IS_UNDEF` and throws `Error: Cannot modify readonly property`.
:::

::: details 2. How did static local variables inside trait methods change between PHP 8.1 and PHP 8.3?
In PHP 8.1, declaring `static $var` inside a trait method was deprecated due to inconsistent state sharing across child classes and trait-using classes. In **PHP 8.3** (RFC *Saner static variables in traits*), behavior was standardized so each class using a trait gets its own independent static variable instance (matching `static` trait properties).
:::

::: tip Practice & Related Core Modules
* Worked "What will happen?" puzzles on `static::` vs `self::` (non-forwarding calls), `Trait` vs `extends` precedence, `private` method inheritance, and `readonly` properties are in [OOP Traps in PHP (`static::`, `Traits`, `readonly`, and visibility)](/php-arch-and-system-design/07-interview-practice/php-code-puzzles#ловушки-ооп-в-php-static-traits-readonly-и-visibility).
* For `#[Attribute]` examples, covariance/contravariance, and DNF types, see [PHP Standard Library (SPL) and Type System](./types-spl.md); for PHP 8.4–8.6 OOP features (Property Hooks, Asymmetric Visibility, `clone($obj, [...])`, and `readonly` defaults), see [Modern PHP 8.4–8.6 Stack and Production Security Hardening](./modern-php-hardening.md).
:::
