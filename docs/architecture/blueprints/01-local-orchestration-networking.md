---
title: "Local Orchestration & Reverse Proxy Networking"
description: "Simulating production subdomain topology locally eliminates environment drift, prevents cross-origin (CORS) surprises, and allows browser cookies (SameSite=Lax,"
tags: ["architecture", "blueprints"]
tracked_components: ["docker-engine"]
verifiedVersion: "n/a"
status: "verified"
lastUpdated: "2026-12-21"
---

# Local Orchestration & Reverse Proxy Networking

Simulating production subdomain topology locally eliminates environment drift, prevents cross-origin (CORS) surprises, and allows browser cookies (`SameSite=Lax`, `HttpOnly`) to behave identically to production.

---

## Repository & Infrastructure Directory Layout

Decouple the three application codebases into independent repositories while centralizing local orchestration and reverse-proxy rules inside a dedicated `docker/` infrastructure folder:

```text
my-project/
├── docker/
│   ├── mysql/
│   │   └── init.sql             # Automated multi-schema & user provisioning
│   ├── nginx/
│   │   └── default.conf         # Subdomain reverse proxy & FastCGI router
│   └── wordpress/
│       └── php.ini              # Custom upload/memory overrides for Headless WP
├── backend-api/                 # Laravel 12+ repository root
│   ├── Dockerfile
│   └── .env
├── frontend-ui/                 # Next.js 16+ repository root
│   ├── Dockerfile
│   └── .env.local
├── cms-content/                 # Headless WordPress 6.9+ repository root
│   └── .env
└── docker-compose.yml           # Master Docker Compose v2 orchestrator
```

---

## Unified `docker-compose.yml` (Docker Compose v2+)

Modern Docker Compose v2 omits the deprecated top-level `version` attribute, uses explicit service `healthcheck` conditions to prevent race conditions during database boot, and isolates `node_modules` and `.next` build caches inside anonymous container volumes to avoid slow host-filesystem I/O on macOS/Windows:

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
      - "3306:3306" # Exposed on host for GUI clients (TablePlus, DBeaver, DataGrip)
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

## Nginx Subdomain Routing & FastCGI Configuration (`docker/nginx/default.conf`)

Nginx terminates incoming port `80` traffic and splits requests based on the `Host` header. Notice two critical architectural details:
1. **WebSocket Upgrade Headers** on `app.test` are mandatory so Next.js Hot Module Replacement (HMR) works seamlessly behind the proxy.
2. **Exact `SCRIPT_FILENAME` Mapping** on FastCGI blocks ensures Nginx passes the container-internal path (`/var/www/html/backend/public/index.php`) matching the volume mount inside `backend-api` and `cms-content`:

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

## Internal Container DNS vs. Host Loopback (`hosts`)

A common pitfall in containerized multi-tier stacks is confusing **browser resolution** with **container-to-container resolution**:

* **Browser Resolution (`/etc/hosts`):** Your host OS maps `127.0.0.1 app.test api.app.test cms.app.test` to `local_nginx_proxy` on port `80`.
* **Container-to-Container Resolution (Docker Bridge DNS):** Inside `local_nextjs`, `127.0.0.1` refers to the Next.js container itself—not Nginx! To allow Next.js Server Components to resolve `http://app.test` via the Nginx proxy inside Docker, add a `networks.app-network.aliases` block to `local-proxy`:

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

With network aliases configured, both your host browser and internal server-side `fetch()` calls resolve `cms.app.test` cleanly without custom host hacks.
