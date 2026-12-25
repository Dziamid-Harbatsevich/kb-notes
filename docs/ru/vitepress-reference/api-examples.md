---
title: "Примеры Runtime API"
description: "Демонстрация runtime API VitePress (useData, метаданные страницы, темы и локали) в интерактивном Markdown-документе."
tags: ["vitepress", "reference"]
verifiedVersion: "1.6.4"
status: "needs-review"
lastUpdated: "2026-12-22"
---

<script setup>
import { useData } from 'vitepress'

const { site, theme, page, frontmatter } = useData()
</script>

# Примеры Runtime API

VitePress предоставляет реактивный хелпер `useData()`, позволяющий обращаться к метаданным сайта, текущей страницы, активной локали и `frontmatter` прямо внутри компонентов Vue и Markdown-файлов.

## Основные объекты `useData()`

* **`site`:** глобальная конфигурация сайта (заголовок, описание, локали).
* **`theme`:** конфигурация темы (`themeConfig` — навигация, сайдбар, поиск).
* **`page`:** метаданные текущей страницы (относительный путь, заголовок, `lastUpdated`).
* **`frontmatter`:** объект YAML-полей текущей страницы.

## Данные текущей страницы в реальном времени

### Заголовок страницы (`page.title`)
<pre>{{ page.title }}</pre>

### Относительный путь (`page.relativePath`)
<pre>{{ page.relativePath }}</pre>

### Frontmatter текущей страницы (`frontmatter`)
<pre>{{ frontmatter }}</pre>

### Локализация сайта (`site.lang`)
<pre>{{ site.lang }}</pre>
