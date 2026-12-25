---
title: "Локальная оркестрация и сетевая маршрутизация Reverse Proxy"
description: "Локальная симуляция production-топологии поддоменов устраняет расхождения окружений, предотвращает сюрпризы с CORS и обеспечивает корректную работу cookie."
tags: ["architecture", "blueprints"]
tracked_components: ["docker-engine"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Локальная оркестрация и сетевая маршрутизация Reverse Proxy

Локальная симуляция production-топологии поддоменов устраняет дрейф конфигураций между окружениями (environment drift), предотвращает неожиданные проблемы с CORS и позволяет браузерным cookie (`SameSite=Lax`, `HttpOnly`) работать идентично production.

---

## Структура репозиториев и директорий инфраструктуры

Разделите три кодовые базы приложений на независимые репозитории, централизовав локальную оркестрацию и правила reverse-proxy в выделенной инфраструктурной директории `docker/`:

```text
my-project/
├── docker/
│   ├── mysql/
│   │   └── init.sql             # Автоматическое создание схем и пользователей БД
│   ├── nginx/
│   │   └── default.conf         # Поддоменный reverse proxy и FastCGI-роутер
│   └── wordpress/
│       └── php.ini              # Кастомные лимиты загрузки и памяти для Headless WP
├── backend-api/                 # Корень репозитория Laravel 12+
│   ├── Dockerfile
│   └── .env
├── frontend-ui/                 # Корень репозитория Next.js 16+
│   ├── Dockerfile
│   └── .env.local
├── cms-content/                 # Корень репозитория Headless WordPress 6.9+
│   └── .env
└── docker-compose.yml           # Мастер-оркестратор Docker Compose v2
```

---

## Единый `docker-compose.yml` (Docker Compose v2+)

Современный Docker Compose v2 не использует устаревший атрибут верхнего уровня `version`, применяет явные условия `healthcheck` для предотвращения race conditions при старте базы данных и изолирует `node_modules` и кэш сборки `.next` в анонимных volume контейнера, чтобы избежать медленного дискового I/O хостовой ФС на macOS/Windows:

```yaml
services:
  # --- Presentation & BFF Layer ---
  frontend-ui:
    container_name: local_nextjs
    build:
      context: ./frontend-ui
      dockerfile: Dockerfile
    volumes:
      - ./frontend-ui:/app
      - /app/.next
      - /app/node_modules
    environment:
      - NEXT_PUBLIC_API_URL=http://app.test
      - NEXT_PUBLIC_WP_URL=http://app.test
      - INTERNAL_WP_GRAPHQL_URL=http://app.test
    networks:
      - app-network

  # --- Transactional Core API Layer ---
  backend-api:
    container_name: local_laravel
    build:
      context: ./backend-api
      dockerfile: Dockerfile
    volumes:
      - ./backend-api:/var/www/html
    environment:
      - DB_CONNECTION=mysql
      - DB_HOST=mysql-db
      - DB_PORT=3306
      - DB_DATABASE=laravel_db
      - DB_USERNAME=laravel_user
      - DB_PASSWORD=laravel_local_secure_pwd
    depends_on:
      mysql-db:
        condition: service_healthy
    networks:
      - app-network

  # --- Content Management Layer ---
  cms-content:
    container_name: local_wordpress
    image: wordpress:6.9-php8.4-fpm-alpine
    volumes:
      - ./cms-content:/var/www/html
      - ./docker/wordpress/php.ini:/usr/local/etc/php/conf.d/custom.ini:ro
    environment:
      - WORDPRESS_DB_HOST=mysql-db
      - WORDPRESS_DB_NAME=wordpress_db
      - WORDPRESS_DB_USER=wordpress_user
      - WORDPRESS_DB_PASSWORD=wordpress_local_secure_pwd
    depends_on:
      mysql-db:
        condition: service_healthy
    networks:
      - app-network

  # --- Centralized Database Engine ---
  mysql-db:
    container_name: local_mysql
    image: mysql:8.4
    ports:
      - "3306:3306" # Проброшен на хост для GUI-клиентов (TablePlus, DBeaver, DataGrip)
    environment:
      - MYSQL_ROOT_PASSWORD=secretlocalpwd
    volumes:
      - mysql-data:/var/lib/mysql
      - ./docker/mysql/init.sql:/docker-entrypoint-initdb.d/init.sql:ro
    healthcheck:
      test: ["CMD", "mysqladmin", "ping", "-h", "localhost", "-uroot", "-psecretlocalpwd"]
      interval: 5s
      timeout: 3s
      retries: 10
    networks:
      - app-network

  # --- Edge Reverse Proxy ---
  local-proxy:
    container_name: local_nginx_proxy
    image: nginx:alpine
    ports:
      - "80:80"
    volumes:
      - ./docker/nginx/default.conf:/etc/nginx/conf.d/default.conf:ro
      - ./backend-api:/var/www/html/backend:ro
      - ./cms-content:/var/www/html/cms:ro
    depends_on:
      - frontend-ui
      - backend-api
      - cms-content
    networks:
      - app-network

networks:
  app-network:
    driver: bridge

volumes:
  mysql-data:
    driver: local
```

---

## Маршрутизация поддоменов и настройка FastCGI в Nginx (`docker/nginx/default.conf`)

Nginx принимает входящий трафик на порту `80` и распределяет запросы на основе заголовка `Host`. Обратите внимание на две критически важные архитектурные детали:
1. **Заголовки WebSocket Upgrade** на `app.test` обязательны, чтобы Hot Module Replacement (HMR) в Next.js корректно работал за прокси.
2. **Точное сопоставление `SCRIPT_FILENAME`** в блоках FastCGI гарантирует, что Nginx передаёт внутренний путь контейнера (`/var/www/html/backend/public/index.php`), соответствующий точке монтирования volume внутри `backend-api` и `cms-content`:

```nginx
# 1. Next.js Frontend UI & BFF (app.test)
server {
    listen 80;
    server_name app.test;

    location / {
        proxy_pass http://frontend-ui:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_cache_bypass \$http_upgrade;
    }
}

# 2. Laravel API Backend (api.app.test)
server {
    listen 80;
    server_name api.app.test;
    root /var/www/html/backend/public;
    index index.php;

    client_max_body_size 64M;

    location / {
        try_files \$uri uri/ /index.php?query_string;
    }

    location ~ \.php\$ {
        fastcgi_pass backend-api:9000;
        fastcgi_index index.php;
        include fastcgi_params;
        fastcgi_param SCRIPT_FILENAME /var/www/html/public\$fastcgi_script_name;
        fastcgi_param HTTP_X_FORWARDED_FOR \$proxy_add_x_forwarded_for;
        fastcgi_param HTTP_X_FORWARDED_PROTO \$scheme;
    }
}

# 3. Headless WordPress CMS (cms.app.test)
server {
    listen 80;
    server_name cms.app.test;
    root /var/www/html/cms;
    index index.php;

    client_max_body_size 128M;

    location / {
        try_files \$uri uri/ /index.php?query_string;
    }

    location ~ \.php\$ {
        fastcgi_pass cms-content:9000;
        fastcgi_index index.php;
        include fastcgi_params;
        fastcgi_param SCRIPT_FILENAME /var/www/html\$fastcgi_script_name;
        fastcgi_param HTTP_X_FORWARDED_FOR \$proxy_add_x_forwarded_for;
        fastcgi_param HTTP_X_FORWARDED_PROTO \$scheme;
    }
}
```

---

## Внутренний DNS контейнеров против Loopback хоста (`hosts`)

Частая ошибка в контейнеризованных многоуровневых стеках — путаница между **разрешением имён в браузере** и **межконтейнерным DNS**:

* **Разрешение имён в браузере (`/etc/hosts`):** хостовая ОС направляет `127.0.0.1 app.test api.app.test cms.app.test` на `local_nginx_proxy` на порту `80`.
* **Межконтейнерное разрешение имён (Docker Bridge DNS):** внутри `local_nextjs` адрес `127.0.0.1` указывает на сам контейнер Next.js, а не на Nginx! To allow Next.js Server Components to resolve `http://app.test` via the Nginx proxy inside Docker, add a `networks.app-network.aliases` block to `local-proxy`:

```yaml
  local-proxy:
    # ... existing config ...
    networks:
      app-network:
        aliases:
          - app.test
          - api.app.test
          - cms.app.test
```

С настроенными сетевыми алиасами и браузер хоста, и внутренние серверные вызовы `fetch()` корректно разрешают `cms.app.test` без костылей в файле hosts контейнеров.
