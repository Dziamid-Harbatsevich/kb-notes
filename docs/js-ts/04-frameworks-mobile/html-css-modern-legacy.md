---
title: "HTML, CSS/SCSS, and Technology Evolution (Bootstrap, jQuery, Slick)"
description: "Senior frontend interviews evaluate layout engineering through accessibility (a11y), rendering performance, modern CSS features (Grid, Container Queries, :has), and legacy migrations."
tags: ["js", "ts", "frameworks-mobile"]
tracked_components: ["nodejs"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# HTML, CSS/SCSS, and Technology Evolution (Bootstrap, jQuery, Slick)

Senior-level frontend interviews assess markup and styling not through obscure property trivia, but through **accessibility (a11y), rendering performance, modern CSS architecture, and concrete engineering reasons for replacing legacy libraries**.

---

## Semantic HTML & Modern CSS

1. **HTML5 Semantics & Accessibility (a11y):**
   * Using semantic elements (`<header>`, `<main>`, `<nav>`, `<article>`, `<section>`, `<button>`, `<dialog>`) instead of nested `<div>` wrappers improves SEO, screen reader navigation, and keyboard accessibility (`Tab`, `Enter`, `Escape`).
   * The native **`<dialog>`** element (alongside the **Popover API** via the `popover` attribute) handles modals and popovers with built-in focus management and promotion to the browser `Top Layer`—eliminating `z-index: 99999` wars.
2. **Modern CSS Capabilities (Replacing Preprocessors & JS Workarounds):**
   * **CSS Grid & Flexbox:** Two-dimensional grid layouts (`grid-template-columns: repeat(auto-fit, minmax(280px, 1fr))`) vs one-dimensional axis alignment.
   * **CSS Custom Properties (`--primary-color`):** Unlike compile-time SCSS variables (`$var`), native CSS variables operate at runtime, cascade through the DOM tree, and enable instant theme switching (Dark/Light) without recompiling stylesheets.
   * **Container Queries (`@container`):** Adapts component styles to the width of **its parent container** rather than the global viewport (`@media`), making UI components genuinely portable across layouts.
   * **The `:has()` Relational Selector ("Parent Selector"):** Styles parent containers based on child state (e.g., `.form-group:has(input:invalid)`).
   * **Native CSS Nesting & `@layer` (Cascade Layers):** Native selector nesting without SCSS and explicit cascade precedence tiers without `!important` overrides.

---

## Tooling Evolution: Why Teams Moved Away from jQuery, Slick, and Bootstrap

Explaining **why a legacy tool became obsolete and what replaced it** demonstrates strong architectural judgment in interviews:

| Tool | Problem It Solved Historically | Why It Is Obsolete in Modern Web Dev | Modern Replacement (2026) |
| :--- | :--- | :--- | :--- |
| **jQuery** | Smoothed over browser incompatibilities (IE6–IE11) and simplified DOM traversal and AJAX. | Native JS (`querySelectorAll`, `fetch`, `classList`, `closest`) covers 95% of its API; imperative DOM mutation conflicts with declarative UIs (React/Vue) and scales poorly. | **Vanilla JS (ES6+)** for lightweight pages; **React / Vue / Angular** for stateful interfaces. |
| **Slick Carousel** | Rapidly built responsive sliders and carousels during the jQuery era. | Tightly coupled to jQuery (~30 KB), dynamically recalculates inline styles in JS on load—causing severe **CLS (Cumulative Layout Shift)** and mobile main-thread jank. | **CSS Scroll Snap** (native 60 FPS scrolling with zero JS) or lightweight zero-dependency libraries (**Embla Carousel** / **Swiper**). |
| **Bootstrap** | Rapidly prototyped responsive grids and pre-styled UI components. | Global stylesheet cascade, uniform "cookie-cutter" aesthetic, specificity wars when overriding styles, and unused CSS bloat. | **Tailwind CSS** (atomic utility classes with dead-style purging at build time) + **Headless UI / Radix UI / Shadcn UI** (accessible unstyled primitives) or **CSS Modules**. |
| **SCSS / Sass** | Added variables, nesting, mixins, and modular partial imports. | Core SCSS features (variables, nesting, `calc()`, `color-mix()`) are now native to CSS; Sass compilation slows down large monorepo builds. | **Native CSS + PostCSS / Lightning CSS** (or **CSS Modules** for local class scoping). |
