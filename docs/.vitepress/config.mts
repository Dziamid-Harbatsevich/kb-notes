import { defineConfig } from 'vitepress'

function prefixRuSidebar(sidebar: Record<string, any[]>) {
  return Object.fromEntries(
    Object.entries(sidebar).map(([base, groups]) => [
      base === '/' ? '/ru/' : `/ru${base}`,
      groups.map((g) => ({
        ...g,
        items: g.items?.map((item: any) => ({
          ...item,
          link: item.link?.startsWith('/') ? `/ru${item.link}` : item.link,
        })),
      })),
    ])
  )
}

const enSidebar = {
  '/architecture/': [
    {
      items: [
        { text: 'Architecture Hub', link: '/architecture/' },
        { text: 'Theory Roadmap (Overview)', link: '/architecture/theory/' },
      ],
    },
    {
      text: '1. Distributed Systems Theory',
      collapsed: false,
      items: [
        { text: 'CAP, PACELC & Consistency Models', link: '/architecture/theory/01-distributed-fundamentals/cap-pacelc-consistency' },
        { text: 'Time, Logical Clocks & Fencing Tokens', link: '/architecture/theory/01-distributed-fundamentals/time-clocks-ordering' },
        { text: 'Replication, Quorums & Consensus (Raft)', link: '/architecture/theory/01-distributed-fundamentals/consensus-replication' },
      ],
    },
    {
      text: '2. Data Scalability & Transactions',
      collapsed: false,
      items: [
        { text: 'Partitioning, Sharding & Consistent Hashing', link: '/architecture/theory/02-data-scalability/partitioning-sharding-routing' },
        { text: 'Distributed Transactions (2PC vs Saga)', link: '/architecture/theory/02-data-scalability/distributed-transactions-sagas' },
        { text: 'Distributed Caching & CDN Topologies', link: '/architecture/theory/02-data-scalability/caching-cdn-topologies' },
      ],
    },
    {
      text: '3. Architectural Styles, DDD & EDA',
      collapsed: false,
      items: [
        { text: 'Modular Monolith, Hexagonal & Clean Arch', link: '/architecture/theory/03-architectural-styles-ddd/architectural-styles-comparison' },
        { text: 'Strategic DDD & Bounded Contexts', link: '/architecture/theory/03-architectural-styles-ddd/domain-driven-design-strategic' },
        { text: 'Event-Driven Architecture, CQRS & ES', link: '/architecture/theory/03-architectural-styles-ddd/event-driven-cqrs-es' },
      ],
    },
    {
      text: '4. Microservices & Resiliency',
      collapsed: false,
      items: [
        { text: 'Decomposition, API Gateway & Service Mesh', link: '/architecture/theory/04-microservices-resiliency/microservices-decomposition-communication' },
        { text: 'Resiliency, Bulkheads & Load Shedding', link: '/architecture/theory/04-microservices-resiliency/resiliency-fault-tolerance' },
        { text: 'Evolutionary Architecture, ADRs & SLOs', link: '/architecture/theory/04-microservices-resiliency/evolutionary-architecture-adr' },
      ],
    },
    {
      text: '5. System Design Case Studies',
      collapsed: false,
      items: [
        { text: '45-Min Playbook & Estimation Guide', link: '/architecture/system-design/' },
        { text: 'Building Blocks: L4/L7 LB, LSM vs B-Tree', link: '/architecture/system-design/01-building-blocks-storage-network' },
        { text: 'Case 1: Snowflake IDs & URL Shortener', link: '/architecture/system-design/02-case-url-shortener-id-generator' },
        { text: 'Case 2: Distributed Rate Limiter', link: '/architecture/system-design/03-case-rate-limiter-api-gateway' },
        { text: 'Case 3: News Feed (Hybrid Fan-Out)', link: '/architecture/system-design/04-case-news-feed-social-graph' },
        { text: 'Case 4: Real-Time Chat & Presence', link: '/architecture/system-design/05-case-chat-realtime-messaging' },
        { text: 'Case 5: Distributed Web Crawler', link: '/architecture/system-design/06-case-distributed-web-crawler' },
        { text: 'Case 6: Video Streaming (HLS & CDN)', link: '/architecture/system-design/07-case-video-streaming-media' },
        { text: 'Case 7: Geospatial Ride-Hailing (H3/S2)', link: '/architecture/system-design/08-case-geolocation-ride-hailing' },
        { text: 'Case 8: AI Inference Gateway & RAG', link: '/architecture/system-design/09-case-ai-inference-rag-platform' },
        { text: 'Case 9: Cloud File Storage & Block Sync', link: '/architecture/system-design/10-case-cloud-file-storage-sync' },
      ],
    },
    {
      text: '6. Practical Blueprints (3-Tier Stack)',
      collapsed: false,
      items: [
        { text: '3-Tier Stack Blueprint (Overview)', link: '/architecture/blueprints/' },
        { text: 'Local Orchestration & Reverse Proxy', link: '/architecture/blueprints/01-local-orchestration-networking' },
        { text: 'Multi-DB Isolation & Migrations', link: '/architecture/blueprints/02-database-isolation-migrations' },
        { text: 'Production Containers & Hardening', link: '/architecture/blueprints/03-production-containers-hardening' },
        { text: 'BFF GraphQL Proxy, ISR & Webhooks', link: '/architecture/blueprints/04-bff-proxy-caching-webhooks' },
        { text: 'Cross-Domain Auth & Perimeter Security', link: '/architecture/blueprints/05-cross-domain-auth-security' },
        { text: 'Cloud Topologies & Cloudflare Edge DNS', link: '/architecture/blueprints/06-cloud-deployment-topologies' },
        { text: 'CI/CD Pipelines & End-to-End Tracing', link: '/architecture/blueprints/07-observability-ci-cd-pipelines' },
      ],
    },
  ],
  '/php-arch-and-system-design/': [
    { items: [{ text: 'Preparation Roadmap (Overview)', link: '/php-arch-and-system-design/' }] },
    {
      text: '1. PHP Core & Standard Library',
      collapsed: false,
      items: [
        { text: 'Type System, SPL, Money & Timezones', link: '/php-arch-and-system-design/01-php-core/types-spl' },
        { text: 'Memory: zval, Refcount, CoW & GC', link: '/php-arch-and-system-design/01-php-core/zval-refcount-cow-gc' },
        { text: 'Memory, Garbage Collector (GC) & Xdebug', link: '/php-arch-and-system-design/01-php-core/memory-gc-debug' },
        { text: 'Arrays: HashTable & Packed Array', link: '/php-arch-and-system-design/01-php-core/hashtable-and-packed-arrays' },
        { text: 'Strings: zend_string, Interned & mbstring', link: '/php-arch-and-system-design/01-php-core/zend-string-and-encodings' },
        { text: 'OOP Under the Hood: zend_object, LSB & Traits', link: '/php-arch-and-system-design/01-php-core/oop-zend-internals' },
        { text: 'Output Constructs: echo vs. print & Opcodes', link: '/php-arch-and-system-design/01-php-core/echo-vs-print' },
        { text: 'Output Buffering & SAPI zend_write', link: '/php-arch-and-system-design/01-php-core/output-buffering' },
        { text: 'Errors, Exceptions & Fiber (PHP 8.x)', link: '/php-arch-and-system-design/01-php-core/errors-exceptions-fibers' },
        { text: 'OPcache, Preloading & JIT (PHP 8.x)', link: '/php-arch-and-system-design/01-php-core/opcache-preloading-jit' },
        { text: 'Zend Engine, OPcache, JIT & Generators', link: '/php-arch-and-system-design/01-php-core/internals-generators' },
        { text: 'PHP Request Lifecycle & SAPI Models', link: '/php-arch-and-system-design/01-php-core/request-lifecycle-and-sapi' },
        { text: 'Async PHP (Fibers, Io\\Poll) & Runners', link: '/php-arch-and-system-design/01-php-core/async-runners' },
        { text: 'Advanced I/O: FFI, flock & Timeouts', link: '/php-arch-and-system-design/01-php-core/advanced-io' },
        { text: 'New Features in PHP 8.6', link: '/php-arch-and-system-design/01-php-core/php86-features' },
        { text: 'PHP 8.4–8.6 Stack & Security Hardening', link: '/php-arch-and-system-design/01-php-core/modern-php-hardening' },
      ],
    },
    {
      text: '2. Design Patterns & Architecture',
      collapsed: false,
      items: [
        { text: 'Core GoF & Related Patterns', link: '/php-arch-and-system-design/02-architecture-patterns/gof-patterns' },
        { text: 'Layered Architectures, DDD & Strangler Fig', link: '/php-arch-and-system-design/02-architecture-patterns/clean-arch-ddd' },
        { text: 'CQRS & Event Sourcing', link: '/php-arch-and-system-design/02-architecture-patterns/cqrs-event-sourcing' },
      ],
    },
    {
      text: '3. Databases & Distributed Systems',
      collapsed: false,
      items: [
        { text: 'SQL, InnoDB, Locking & Cache', link: '/php-arch-and-system-design/03-databases-distributed/sql-innodb-cache' },
        { text: 'DB Schema Patterns: Trees, SCD2, JSONB', link: '/php-arch-and-system-design/03-databases-distributed/schema-design-patterns' },
        { text: 'PostgreSQL/MySQL Internals & HA (Patroni)', link: '/php-arch-and-system-design/03-databases-distributed/db-internals-ha' },
        { text: 'Search (Elasticsearch) & OLAP (ClickHouse)', link: '/php-arch-and-system-design/03-databases-distributed/search-olap' },
        { text: 'Message Brokers (RabbitMQ/Kafka), Outbox & Saga', link: '/php-arch-and-system-design/03-databases-distributed/brokers-distributed' },
        { text: 'AI Integrations, RAG, Agents & MCP', link: '/php-arch-and-system-design/03-databases-distributed/ai-rag-llm' },
      ],
    },
    {
      text: '4. API, Security & Code Quality',
      collapsed: false,
      items: [
        { text: 'API Design, gRPC/GraphQL & Rate Limiting', link: '/php-arch-and-system-design/04-api-security-quality/api-design-perimeter' },
        { text: 'Web Application Security (OWASP)', link: '/php-arch-and-system-design/04-api-security-quality/security-owasp' },
        { text: 'Testing, PHPStan & Deptrac', link: '/php-arch-and-system-design/04-api-security-quality/testing-quality' },
      ],
    },
    {
      text: '5. Operations, Networking & Observability',
      collapsed: false,
      items: [
        { text: 'Networking, HTTP/3, Docker (Multi-stage) & K8s', link: '/php-arch-and-system-design/05-operations-observability/network-k8s-prod' },
        { text: 'Observability: Logs, Metrics & Traces', link: '/php-arch-and-system-design/05-operations-observability/observability' },
        { text: 'Real-Time: SSE, WebSockets & Reverb', link: '/php-arch-and-system-design/05-operations-observability/realtime-websockets' },
        { text: 'PHP Project Upgrade Strategy', link: '/php-arch-and-system-design/05-operations-observability/upgrading-strategy' },
        { text: 'Git Workflow & Engineering Culture', link: '/php-arch-and-system-design/05-operations-observability/git-workflow' },
      ],
    },
    {
      text: '6. Frameworks Under Highload',
      collapsed: false,
      items: [
        { text: 'Laravel Deep Dive: Octane, Horizon, Eloquent', link: '/php-arch-and-system-design/06-frameworks/laravel-deep-dive' },
        { text: 'Symfony Deep Dive: DI, Doctrine, Messenger', link: '/php-arch-and-system-design/06-frameworks/symfony-deep-dive' },
        { text: 'Laravel & Symfony Internals', link: '/php-arch-and-system-design/06-frameworks/frameworks-internals' },
        { text: 'Laravel & Symfony Highload Patterns', link: '/php-arch-and-system-design/06-frameworks/laravel-symfony' },
      ],
    },
    {
      text: '7. Interview Practice',
      collapsed: false,
      items: [
        { text: 'Capacity Estimation & Architecture Evolution', link: '/php-arch-and-system-design/07-interview-practice/capacity-estimation' },
        { text: 'Algorithms & Big O in PHP', link: '/php-arch-and-system-design/07-interview-practice/algorithms-big-o' },
        { text: 'Live-Coding Refactoring (PHP 8.6)', link: '/php-arch-and-system-design/07-interview-practice/live-coding' },
        { text: '"What Does This Code Output?" Puzzles (PHP)', link: '/php-arch-and-system-design/07-interview-practice/php-code-puzzles' },
        { text: 'System Design Cases & Decision Matrix', link: '/php-arch-and-system-design/07-interview-practice/system-design' },
        { text: 'Blitz, Tricky & STAR Questions', link: '/php-arch-and-system-design/07-interview-practice/cheatsheet-behavioral' },
      ],
    },
  ],
  '/go-microservices/': [
    { items: [{ text: 'Preparation Roadmap (Overview)', link: '/go-microservices/' }] },
    {
      text: '1. Go Core, Memory & Types',
      collapsed: false,
      items: [
        { text: 'Lifecycle, Stack/Heap & Pointers', link: '/go-microservices/01-go-internals/runtime-memory-pointers' },
        { text: 'GC (GOMEMLIMIT), weak & unsafe', link: '/go-microservices/01-go-internals/gc-weak-unsafe' },
        { text: 'Types, Slices, Maps (Swiss) & Generics', link: '/go-microservices/01-go-internals/types-slices-maps' },
        { text: 'Iterators (iter.Seq) & os.Root', link: '/go-microservices/01-go-internals/iterators-stdlib' },
        { text: 'Composition, Interfaces & typed nil', link: '/go-microservices/01-go-internals/composition-interfaces' },
        { text: 'Errors (errors.Is/As) & Validation', link: '/go-microservices/01-go-internals/errors-validation' },
      ],
    },
    {
      text: '2. Modules & Architecture',
      collapsed: false,
      items: [
        { text: 'Go Modules (go.sum, MVS) & Workspaces', link: '/go-microservices/02-architecture-modules/modules-workspaces' },
        { text: 'Project Layout (/internal), Clean Arch & DI', link: '/go-microservices/02-architecture-modules/project-layout-di' },
        { text: 'Official Laravel Go Framework (laravel/go)', link: '/go-microservices/02-architecture-modules/laravel-go-framework' },
      ],
    },
    {
      text: '3. Concurrency & Multithreading',
      collapsed: false,
      items: [
        { text: 'Goroutines & GMP Scheduler', link: '/go-microservices/03-concurrency/goroutines-scheduler' },
        { text: 'Channels, select, Mutex, Once & Pool', link: '/go-microservices/03-concurrency/channels-sync-primitives' },
        { text: 'Context, Worker Pool & errgroup', link: '/go-microservices/03-concurrency/context-worker-pools' },
      ],
    },
    {
      text: '4. Networking, REST/gRPC & Resiliency',
      collapsed: false,
      items: [
        { text: 'net/http, Middleware & JSON Streams', link: '/go-microservices/04-net-microservices/http-middleware-json' },
        { text: 'gRPC, Protobuf, Retry & Circuit Breaker', link: '/go-microservices/04-net-microservices/grpc-resilience' },
      ],
    },
    {
      text: '5. Databases, Cache & Brokers',
      collapsed: false,
      items: [
        { text: 'Pools (*sql.DB/pgx), BeginTx & sqlc', link: '/go-microservices/05-databases-messaging/sql-pools-transactions' },
        { text: 'Redis, singleflight, NoSQL, Kafka & Saga', link: '/go-microservices/05-databases-messaging/nosql-cache-messaging' },
      ],
    },
    {
      text: '6. Production & Interview Practice',
      collapsed: false,
      items: [
        { text: 'Docker (scratch), Graceful Shutdown & slog', link: '/go-microservices/06-production-practice/docker-observability-ci' },
        { text: 'Testing, synctest, -race, pprof & Review', link: '/go-microservices/06-production-practice/testing-synctest-pprof' },
        { text: 'Live-Coding Concurrency Challenges', link: '/go-microservices/06-production-practice/live-coding-concurrency' },
        { text: '"What will happen?" Puzzles & Blitz', link: '/go-microservices/06-production-practice/interview-puzzles-cheatsheet' },
      ],
    },
  ],
  '/js-ts/': [
    { items: [{ text: 'Preparation Roadmap (Overview)', link: '/js-ts/' }] },
    {
      text: '1. JS Core, V8 & Event Loop',
      collapsed: false,
      items: [
        { text: 'Types, Closures, this, Prototypes & using', link: '/js-ts/01-js-v8-runtime/types-closures-prototypes' },
        { text: 'Event Loop (Browser vs Node.js) & Promises', link: '/js-ts/01-js-v8-runtime/event-loop-promises' },
        { text: 'V8 Engine, Memory & Leaks (GC)', link: '/js-ts/01-js-v8-runtime/v8-memory-performance' },
      ],
    },
    {
      text: '2. Advanced TypeScript',
      collapsed: false,
      items: [
        { text: 'Type System, Type Guards & Generics', link: '/js-ts/02-typescript/ts-types-generics' },
        { text: 'Mapped/Conditional, infer, satisfies & tsgo', link: '/js-ts/02-typescript/ts-advanced-patterns' },
      ],
    },
    {
      text: '3. React, MobX & SSR / SSG',
      collapsed: false,
      items: [
        { text: 'React (Fiber, Hooks, React 19 & Patterns)', link: '/js-ts/03-react-ecosystem/react-internals-hooks' },
        { text: 'State Management: MobX, Zustand, TanStack Query', link: '/js-ts/03-react-ecosystem/state-mobx-query' },
        { text: 'Next.js 15/16 (use cache), Astro & RSC', link: '/js-ts/03-react-ecosystem/nextjs-ssr-architecture' },
      ],
    },
    {
      text: '4. Vue, Angular, Mobile & Styling',
      collapsed: false,
      items: [
        { text: 'Vue 3 (Reactivity/Pinia) & Angular (Signals/DI)', link: '/js-ts/04-frameworks-mobile/vue-angular-comparison' },
        { text: 'Mobile: Expo (JSI/Fabric), Capacitor & PWA', link: '/js-ts/04-frameworks-mobile/mobile-expo-capacitor' },
        { text: 'HTML, CSS/SCSS & Status of Bootstrap/jQuery/Slick', link: '/js-ts/04-frameworks-mobile/html-css-modern-legacy' },
      ],
    },
    {
      text: '5. Node.js & Bundlers',
      collapsed: false,
      items: [
        { text: 'Node.js (libuv, Streams, Workers) & BFF', link: '/js-ts/05-nodejs-tooling/nodejs-streams-architecture' },
        { text: 'Bundlers: Vite (Rolldown), Webpack & Babel', link: '/js-ts/05-nodejs-tooling/bundlers-vite-webpack-babel' },
      ],
    },
    {
      text: '6. Architecture, Web Vitals & Practice',
      collapsed: false,
      items: [
        { text: 'FSD, Storybook, Web Vitals & Service Workers', link: '/js-ts/06-architecture-practice/frontend-arch-webvitals' },
        { text: 'Security (XSS/Cookies), Zod & Testing', link: '/js-ts/06-architecture-practice/security-testing-ts' },
        { text: '"What Will the Console Output?" & Blitz', link: '/js-ts/06-architecture-practice/interview-puzzles-cheatsheet' },
      ],
    },
  ],
  '/cms/': [
    { items: [{ text: 'CMS Overview: WordPress vs Drupal', link: '/cms/' }] },
    {
      text: 'WordPress (6.7–6.9+ & Enterprise)',
      collapsed: false,
      items: [
        { text: 'WordPress Preparation Roadmap', link: '/cms/wp/' },
        { text: 'Core, Hooks, $wpdb & Custom Tables', link: '/cms/wp/architecture-hooks-db' },
        { text: 'Gutenberg, Block Bindings & Interactivity API', link: '/cms/wp/gutenberg-blocks-modern-api' },
        { text: 'REST API, WPGraphQL & Headless', link: '/cms/wp/rest-graphql-headless' },
        { text: 'Highload (Redis, HPOS) & Security', link: '/cms/wp/performance-highload-security' },
        { text: 'Bedrock, WP-CLI & Tricky WP Questions', link: '/cms/wp/enterprise-wp-bedrock-practice' },
      ],
    },
    {
      text: 'Drupal (10 / 11 & Symfony Core)',
      collapsed: false,
      items: [
        { text: 'Drupal Preparation Roadmap', link: '/cms/drupal/' },
        { text: 'Architecture, DI, OOP Hooks & Plugins', link: '/cms/drupal/architecture-symfony-plugins' },
        { text: 'Entity API, Field API, EntityQuery & Views', link: '/cms/drupal/entities-fields-views' },
        { text: 'Twig, Render API, SDC & Experience Builder', link: '/cms/drupal/theming-sdc-experience-builder' },
        { text: 'Cache API (Tags/Contexts), BigPipe & Queues', link: '/cms/drupal/cache-api-performance' },
        { text: 'CMI, Recipes, Drush & Tricky Questions', link: '/cms/drupal/config-management-recipes-practice' },
      ],
    },
  ],
  '/rust/': [
    { items: [{ text: 'Rust Preparation Roadmap', link: '/rust/' }] },
    {
      text: '1. Memory, Ownership & Types',
      collapsed: false,
      items: [
        { text: 'Ownership, Borrowing & Lifetimes', link: '/rust/01-memory-ownership-types/ownership-borrowing-lifetimes' },
        { text: 'Smart Pointers (Arc, Mutex, Cow)', link: '/rust/01-memory-ownership-types/smart-pointers-interior-mutability' },
        { text: 'Enums, Option/Result, Traits & Generics', link: '/rust/01-memory-ownership-types/structs-enums-traits-generics' },
      ],
    },
    {
      text: '2. Concurrency & Tokio',
      collapsed: false,
      items: [
        { text: 'Threads, Channels, Send/Sync & Rayon', link: '/rust/02-concurrency-async-tokio/threads-channels-send-sync' },
        { text: 'Async Futures & Tokio Runtime', link: '/rust/02-concurrency-async-tokio/async-futures-tokio-runtime' },
      ],
    },
    {
      text: '3. Axum, Tower & Databases',
      collapsed: false,
      items: [
        { text: 'Axum, Tower Middleware, Serde & Tonic', link: '/rust/03-web-frameworks-data/axum-tower-microservices' },
        { text: 'SQLx (Compile-Time SQL), Redis & Kafka', link: '/rust/03-web-frameworks-data/sqlx-databases-transactions' },
      ],
    },
    {
      text: '4. Official Laravel Rust Framework',
      collapsed: false,
      items: [
        { text: 'Architecture, Request Lifecycle, Models & DB', link: '/rust/04-laravel-rust/architecture-routing-models' },
        { text: 'Inertia.js, Queues, Workflows & Comparison', link: '/rust/04-laravel-rust/inertia-queues-workflows-practice' },
      ],
    },
    {
      text: '5. Wasm, Production & Practice',
      collapsed: false,
      items: [
        { text: 'WebAssembly (Wasm), FFI & Cargo', link: '/rust/05-wasm-production-practice/webassembly-ffi-tooling' },
        { text: 'Docker, Tracing (OTel) & Testing', link: '/rust/05-wasm-production-practice/docker-observability-testing' },
        { text: '"Will This Code Compile?" Puzzles & Blitz', link: '/rust/05-wasm-production-practice/interview-puzzles-cheatsheet' },
      ],
    },
  ],
  '/vitepress-reference/': [
    {
      text: 'VitePress Syntax Reference',
      collapsed: false,
      items: [
        { text: 'Reference Overview', link: '/vitepress-reference/' },
        { text: 'Markdown Examples', link: '/vitepress-reference/markdown-examples' },
        { text: 'Runtime API Examples', link: '/vitepress-reference/api-examples' },
      ],
    },
  ],
}

const ruSidebar = {
  '/architecture/': [
    {
      items: [
        { text: 'Архитектура', link: '/architecture/' },
        { text: 'Карта теории (Обзор)', link: '/architecture/theory/' },
      ],
    },
    {
      text: '1. Теория распределённых систем',
      collapsed: false,
      items: [
        { text: 'CAP, PACELC и модели согласованности', link: '/architecture/theory/01-distributed-fundamentals/cap-pacelc-consistency' },
        { text: 'Время, логические часы и Fencing Tokens', link: '/architecture/theory/01-distributed-fundamentals/time-clocks-ordering' },
        { text: 'Репликация, кворумы и консенсус (Raft)', link: '/architecture/theory/01-distributed-fundamentals/consensus-replication' },
      ],
    },
    {
      text: '2. Масштабирование данных и транзакции',
      collapsed: false,
      items: [
        { text: 'Партиционирование, шардирование и Consistent Hashing', link: '/architecture/theory/02-data-scalability/partitioning-sharding-routing' },
        { text: 'Распределённые транзакции (2PC vs Saga)', link: '/architecture/theory/02-data-scalability/distributed-transactions-sagas' },
        { text: 'Распределённое кэширование и топологии CDN', link: '/architecture/theory/02-data-scalability/caching-cdn-topologies' },
      ],
    },
    {
      text: '3. Архитектурные стили, DDD и EDA',
      collapsed: false,
      items: [
        { text: 'Modular Monolith, Hexagonal и Clean Arch', link: '/architecture/theory/03-architectural-styles-ddd/architectural-styles-comparison' },
        { text: 'Стратегический DDD и Bounded Contexts', link: '/architecture/theory/03-architectural-styles-ddd/domain-driven-design-strategic' },
        { text: 'Event-Driven Architecture, CQRS и ES', link: '/architecture/theory/03-architectural-styles-ddd/event-driven-cqrs-es' },
      ],
    },
    {
      text: '4. Микросервисы и отказоустойчивость',
      collapsed: false,
      items: [
        { text: 'Декомпозиция, API Gateway и Service Mesh', link: '/architecture/theory/04-microservices-resiliency/microservices-decomposition-communication' },
        { text: 'Отказоустойчивость, Bulkheads и Load Shedding', link: '/architecture/theory/04-microservices-resiliency/resiliency-fault-tolerance' },
        { text: 'Эволюционная архитектура, ADRs и SLO', link: '/architecture/theory/04-microservices-resiliency/evolutionary-architecture-adr' },
      ],
    },
    {
      text: '5. Кейсы System Design',
      collapsed: false,
      items: [
        { text: '45-минутный Playbook и оценка ёмкости', link: '/architecture/system-design/' },
        { text: 'Building Blocks: L4/L7 LB, LSM vs B-Tree', link: '/architecture/system-design/01-building-blocks-storage-network' },
        { text: 'Кейс 1: Snowflake IDs и URL Shortener', link: '/architecture/system-design/02-case-url-shortener-id-generator' },
        { text: 'Кейс 2: Распределённый Rate Limiter', link: '/architecture/system-design/03-case-rate-limiter-api-gateway' },
        { text: 'Кейс 3: Новостная лента (Hybrid Fan-Out)', link: '/architecture/system-design/04-case-news-feed-social-graph' },
        { text: 'Кейс 4: Real-Time чат и Presence', link: '/architecture/system-design/05-case-chat-realtime-messaging' },
        { text: 'Кейс 5: Распределённый Web Crawler', link: '/architecture/system-design/06-case-distributed-web-crawler' },
        { text: 'Кейс 6: Видеостриминг (HLS и CDN)', link: '/architecture/system-design/07-case-video-streaming-media' },
        { text: 'Кейс 7: Геосервисы и Ride-Hailing (H3/S2)', link: '/architecture/system-design/08-case-geolocation-ride-hailing' },
        { text: 'Кейс 8: AI Inference Gateway и RAG', link: '/architecture/system-design/09-case-ai-inference-rag-platform' },
        { text: 'Кейс 9: Облачное хранилище и Block Sync', link: '/architecture/system-design/10-case-cloud-file-storage-sync' },
      ],
    },
    {
      text: '6. Практические блюпринты (3-Tier Stack)',
      collapsed: false,
      items: [
        { text: 'Блюпринт 3-уровневого стека (Обзор)', link: '/architecture/blueprints/' },
        { text: 'Локальная оркестрация и Reverse Proxy', link: '/architecture/blueprints/01-local-orchestration-networking' },
        { text: 'Изоляция нескольких БД и миграции', link: '/architecture/blueprints/02-database-isolation-migrations' },
        { text: 'Production-контейнеры и Hardening', link: '/architecture/blueprints/03-production-containers-hardening' },
        { text: 'BFF GraphQL Proxy, ISR и Webhooks', link: '/architecture/blueprints/04-bff-proxy-caching-webhooks' },
        { text: 'Кросс-доменная аутентификация и безопасность', link: '/architecture/blueprints/05-cross-domain-auth-security' },
        { text: 'Облачные топологии и Cloudflare Edge DNS', link: '/architecture/blueprints/06-cloud-deployment-topologies' },
        { text: 'CI/CD-пайплайны и сквозной трейсинг', link: '/architecture/blueprints/07-observability-ci-cd-pipelines' },
      ],
    },
  ],
  '/php-arch-and-system-design/': [
    { items: [{ text: 'Карта подготовки (Обзор)', link: '/php-arch-and-system-design/' }] },
    {
      text: '1. Ядро и стандартная библиотека PHP',
      collapsed: false,
      items: [
        { text: 'Система типов, SPL, Деньги и Timezones', link: '/php-arch-and-system-design/01-php-core/types-spl' },
        { text: 'Память: zval, Refcount, CoW и GC', link: '/php-arch-and-system-design/01-php-core/zval-refcount-cow-gc' },
        { text: 'Память, сборщик мусора (GC) и Xdebug', link: '/php-arch-and-system-design/01-php-core/memory-gc-debug' },
        { text: 'Массивы: HashTable и Packed Array', link: '/php-arch-and-system-design/01-php-core/hashtable-and-packed-arrays' },
        { text: 'Строки: zend_string, Interned и mbstring', link: '/php-arch-and-system-design/01-php-core/zend-string-and-encodings' },
        { text: 'ООП под капотом: zend_object, LSB и Traits', link: '/php-arch-and-system-design/01-php-core/oop-zend-internals' },
        { text: 'Конструкции вывода: echo vs. print и опкоды', link: '/php-arch-and-system-design/01-php-core/echo-vs-print' },
        { text: 'Output Buffering и SAPI zend_write', link: '/php-arch-and-system-design/01-php-core/output-buffering' },
        { text: 'Ошибки, исключения и Fiber (PHP 8.x)', link: '/php-arch-and-system-design/01-php-core/errors-exceptions-fibers' },
        { text: 'OPcache, Preloading и JIT (PHP 8.x)', link: '/php-arch-and-system-design/01-php-core/opcache-preloading-jit' },
        { text: 'Zend Engine, OPcache, JIT и Генераторы', link: '/php-arch-and-system-design/01-php-core/internals-generators' },
        { text: 'Жизненный цикл PHP и модели SAPI', link: '/php-arch-and-system-design/01-php-core/request-lifecycle-and-sapi' },
        { text: 'Асинхронный PHP (Fibers, Io\\Poll) и раннеры', link: '/php-arch-and-system-design/01-php-core/async-runners' },
        { text: 'Продвинутый I/O: FFI, flock и таймауты', link: '/php-arch-and-system-design/01-php-core/advanced-io' },
        { text: 'Новые возможности PHP 8.6', link: '/php-arch-and-system-design/01-php-core/php86-features' },
        { text: 'Связка PHP 8.4–8.6 и Security Hardening', link: '/php-arch-and-system-design/01-php-core/modern-php-hardening' },
      ],
    },
    {
      text: '2. Паттерны и Архитектура',
      collapsed: false,
      items: [
        { text: 'Базовые паттерны GoF и смежные', link: '/php-arch-and-system-design/02-architecture-patterns/gof-patterns' },
        { text: 'Слоистые архитектуры, DDD и Strangler Fig', link: '/php-arch-and-system-design/02-architecture-patterns/clean-arch-ddd' },
        { text: 'CQRS и Event Sourcing', link: '/php-arch-and-system-design/02-architecture-patterns/cqrs-event-sourcing' },
      ],
    },
    {
      text: '3. Базы данных и Распределённые системы',
      collapsed: false,
      items: [
        { text: 'SQL, InnoDB, блокировки и Кэш', link: '/php-arch-and-system-design/03-databases-distributed/sql-innodb-cache' },
        { text: 'Паттерны схем БД: Деревья, SCD2, JSONB', link: '/php-arch-and-system-design/03-databases-distributed/schema-design-patterns' },
        { text: 'Физика PostgreSQL/MySQL и HA (Patroni)', link: '/php-arch-and-system-design/03-databases-distributed/db-internals-ha' },
        { text: 'Поиск (Elasticsearch) и OLAP (ClickHouse)', link: '/php-arch-and-system-design/03-databases-distributed/search-olap' },
        { text: 'Брокеры (RabbitMQ/Kafka), Outbox и Saga', link: '/php-arch-and-system-design/03-databases-distributed/brokers-distributed' },
        { text: 'AI-интеграции, RAG, Агенты и MCP', link: '/php-arch-and-system-design/03-databases-distributed/ai-rag-llm' },
      ],
    },
    {
      text: '4. API, Безопасность и Качество кода',
      collapsed: false,
      items: [
        { text: 'API-дизайн, gRPC/GraphQL и Rate Limit', link: '/php-arch-and-system-design/04-api-security-quality/api-design-perimeter' },
        { text: 'Безопасность веб-приложений (OWASP)', link: '/php-arch-and-system-design/04-api-security-quality/security-owasp' },
        { text: 'Тестирование, PHPStan и Deptrac', link: '/php-arch-and-system-design/04-api-security-quality/testing-quality' },
      ],
    },
    {
      text: '5. Эксплуатация, Сеть и Observability',
      collapsed: false,
      items: [
        { text: 'Сеть, HTTP/3, Docker (Multi-stage) и K8s', link: '/php-arch-and-system-design/05-operations-observability/network-k8s-prod' },
        { text: 'Observability: Логи, Метрики, Трейсы', link: '/php-arch-and-system-design/05-operations-observability/observability' },
        { text: 'Real-Time: SSE, WebSockets и Reverb', link: '/php-arch-and-system-design/05-operations-observability/realtime-websockets' },
        { text: 'Стратегия обновления PHP-проектов', link: '/php-arch-and-system-design/05-operations-observability/upgrading-strategy' },
        { text: 'Git Workflow и культура разработки', link: '/php-arch-and-system-design/05-operations-observability/git-workflow' },
      ],
    },
    {
      text: '6. Фреймворки под нагрузкой',
      collapsed: false,
      items: [
        { text: 'Углублённый Laravel: Octane, Horizon, Eloquent', link: '/php-arch-and-system-design/06-frameworks/laravel-deep-dive' },
        { text: 'Углублённый Symfony: DI, Doctrine, Messenger', link: '/php-arch-and-system-design/06-frameworks/symfony-deep-dive' },
        { text: 'Внутреннее устройство Laravel и Symfony', link: '/php-arch-and-system-design/06-frameworks/frameworks-internals' },
        { text: 'Laravel и Symfony Highload-паттерны', link: '/php-arch-and-system-design/06-frameworks/laravel-symfony' },
      ],
    },
    {
      text: '7. Практика собеседований',
      collapsed: false,
      items: [
        { text: 'Capacity Estimation и Эволюция архитектуры', link: '/php-arch-and-system-design/07-interview-practice/capacity-estimation' },
        { text: 'Алгоритмы и Big O в PHP', link: '/php-arch-and-system-design/07-interview-practice/algorithms-big-o' },
        { text: 'Live-Coding рефакторинг (PHP 8.6)', link: '/php-arch-and-system-design/07-interview-practice/live-coding' },
        { text: 'Задачи «Что выведет этот код?» (PHP)', link: '/php-arch-and-system-design/07-interview-practice/php-code-puzzles' },
        { text: 'System Design кейсы и Decision Matrix', link: '/php-arch-and-system-design/07-interview-practice/system-design' },
        { text: 'Блиц, каверзные и STAR вопросы', link: '/php-arch-and-system-design/07-interview-practice/cheatsheet-behavioral' },
      ],
    },
  ],
  '/go-microservices/': [
    { items: [{ text: 'Карта подготовки (Обзор)', link: '/go-microservices/' }] },
    {
      text: '1. Ядро Go, Память и Типы',
      collapsed: false,
      items: [
        { text: 'Жизненный цикл, Стек/Куча и Указатели', link: '/go-microservices/01-go-internals/runtime-memory-pointers' },
        { text: 'GC (GOMEMLIMIT), weak и unsafe', link: '/go-microservices/01-go-internals/gc-weak-unsafe' },
        { text: 'Типы, Slices, Maps (Swiss) и Дженерики', link: '/go-microservices/01-go-internals/types-slices-maps' },
        { text: 'Итераторы (iter.Seq) и os.Root', link: '/go-microservices/01-go-internals/iterators-stdlib' },
        { text: 'Композиция, Интерфейсы и typed nil', link: '/go-microservices/01-go-internals/composition-interfaces' },
        { text: 'Ошибки (errors.Is/As) и Валидация', link: '/go-microservices/01-go-internals/errors-validation' },
      ],
    },
    {
      text: '2. Модули и Архитектура',
      collapsed: false,
      items: [
        { text: 'Go Modules (go.sum, MVS) и Workspaces', link: '/go-microservices/02-architecture-modules/modules-workspaces' },
        { text: 'Структура (/internal), Clean Arch и DI', link: '/go-microservices/02-architecture-modules/project-layout-di' },
        { text: 'Официальный фреймворк Laravel Go (laravel/go)', link: '/go-microservices/02-architecture-modules/laravel-go-framework' },
      ],
    },
    {
      text: '3. Concurrency и Многопоточность',
      collapsed: false,
      items: [
        { text: 'Горутины и планировщик GMP', link: '/go-microservices/03-concurrency/goroutines-scheduler' },
        { text: 'Каналы, select, Mutex, Once, Pool', link: '/go-microservices/03-concurrency/channels-sync-primitives' },
        { text: 'Context, Worker Pool и errgroup', link: '/go-microservices/03-concurrency/context-worker-pools' },
      ],
    },
    {
      text: '4. Сеть, REST/gRPC и Отказоустойчивость',
      collapsed: false,
      items: [
        { text: 'net/http, Middleware и JSON Streams', link: '/go-microservices/04-net-microservices/http-middleware-json' },
        { text: 'gRPC, Protobuf, Retry и Circuit Breaker', link: '/go-microservices/04-net-microservices/grpc-resilience' },
      ],
    },
    {
      text: '5. Базы данных, Кэш и Брокеры',
      collapsed: false,
      items: [
        { text: 'Пулы (*sql.DB/pgx), BeginTx и sqlc', link: '/go-microservices/05-databases-messaging/sql-pools-transactions' },
        { text: 'Redis, singleflight, NoSQL, Kafka и Saga', link: '/go-microservices/05-databases-messaging/nosql-cache-messaging' },
      ],
    },
    {
      text: '6. Production и Практика интервью',
      collapsed: false,
      items: [
        { text: 'Docker (scratch), Graceful Shutdown, slog', link: '/go-microservices/06-production-practice/docker-observability-ci' },
        { text: 'Тесты, synctest, -race, pprof и Review', link: '/go-microservices/06-production-practice/testing-synctest-pprof' },
        { text: 'Live-Coding задачи на Concurrency', link: '/go-microservices/06-production-practice/live-coding-concurrency' },
        { text: 'Задачи «What will happen?» и Блиц', link: '/go-microservices/06-production-practice/interview-puzzles-cheatsheet' },
      ],
    },
  ],
  '/js-ts/': [
    { items: [{ text: 'Карта подготовки (Обзор)', link: '/js-ts/' }] },
    {
      text: '1. Ядро JS, V8 и Event Loop',
      collapsed: false,
      items: [
        { text: 'Типы, замыкания, this, прототипы и using', link: '/js-ts/01-js-v8-runtime/types-closures-prototypes' },
        { text: 'Event Loop (Browser vs Node.js) и Promises', link: '/js-ts/01-js-v8-runtime/event-loop-promises' },
        { text: 'Движок V8, память и утечки (GC)', link: '/js-ts/01-js-v8-runtime/v8-memory-performance' },
      ],
    },
    {
      text: '2. Продвинутый TypeScript',
      collapsed: false,
      items: [
        { text: 'Система типов, Type Guards и Generics', link: '/js-ts/02-typescript/ts-types-generics' },
        { text: 'Mapped/Conditional, infer, satisfies и tsgo', link: '/js-ts/02-typescript/ts-advanced-patterns' },
      ],
    },
    {
      text: '3. React, MobX и SSR / SSG',
      collapsed: false,
      items: [
        { text: 'React (Fiber, Hooks, React 19 и паттерны)', link: '/js-ts/03-react-ecosystem/react-internals-hooks' },
        { text: 'State Management: MobX, Zustand, TanStack Query', link: '/js-ts/03-react-ecosystem/state-mobx-query' },
        { text: 'Next.js 15/16 (use cache), Astro и RSC', link: '/js-ts/03-react-ecosystem/nextjs-ssr-architecture' },
      ],
    },
    {
      text: '4. Vue, Angular, Mobile и Верстка',
      collapsed: false,
      items: [
        { text: 'Vue 3 (Reactivity/Pinia) и Angular (Signals/DI)', link: '/js-ts/04-frameworks-mobile/vue-angular-comparison' },
        { text: 'Mobile: Expo (JSI/Fabric), Capacitor и PWA', link: '/js-ts/04-frameworks-mobile/mobile-expo-capacitor' },
        { text: 'HTML, CSS/SCSS и статус Bootstrap/jQuery/Slick', link: '/js-ts/04-frameworks-mobile/html-css-modern-legacy' },
      ],
    },
    {
      text: '5. Node.js и Сборщики',
      collapsed: false,
      items: [
        { text: 'Node.js (libuv, Streams, Workers) и BFF', link: '/js-ts/05-nodejs-tooling/nodejs-streams-architecture' },
        { text: 'Сборщики: Vite (Rolldown), Webpack и Babel', link: '/js-ts/05-nodejs-tooling/bundlers-vite-webpack-babel' },
      ],
    },
    {
      text: '6. Архитектура, Web Vitals и Практика',
      collapsed: false,
      items: [
        { text: 'FSD, Storybook, Web Vitals и Service Workers', link: '/js-ts/06-architecture-practice/frontend-arch-webvitals' },
        { text: 'Безопасность (XSS/Cookies), Zod и Тесты', link: '/js-ts/06-architecture-practice/security-testing-ts' },
        { text: 'Задачи «Что выведет консоль?» и Блиц', link: '/js-ts/06-architecture-practice/interview-puzzles-cheatsheet' },
      ],
    },
  ],
  '/cms/': [
    { items: [{ text: 'Обзор CMS: WordPress vs Drupal', link: '/cms/' }] },
    {
      text: 'WordPress (6.7–6.9+ & Enterprise)',
      collapsed: false,
      items: [
        { text: 'Карта подготовки по WordPress', link: '/cms/wp/' },
        { text: 'Ядро, Hooks, $wpdb и Custom Tables', link: '/cms/wp/architecture-hooks-db' },
        { text: 'Gutenberg, Block Bindings и Interactivity API', link: '/cms/wp/gutenberg-blocks-modern-api' },
        { text: 'REST API, WPGraphQL и Headless', link: '/cms/wp/rest-graphql-headless' },
        { text: 'Highload (Redis, HPOS) и Безопасность', link: '/cms/wp/performance-highload-security' },
        { text: 'Bedrock, WP-CLI и Каверзные вопросы WP', link: '/cms/wp/enterprise-wp-bedrock-practice' },
      ],
    },
    {
      text: 'Drupal (10 / 11 & Symfony Core)',
      collapsed: false,
      items: [
        { text: 'Карта подготовки по Drupal', link: '/cms/drupal/' },
        { text: 'Архитектура, DI, OOP Hooks и Plugins', link: '/cms/drupal/architecture-symfony-plugins' },
        { text: 'Entity API, Field API, EntityQuery и Views', link: '/cms/drupal/entities-fields-views' },
        { text: 'Twig, Render API, SDC и Experience Builder', link: '/cms/drupal/theming-sdc-experience-builder' },
        { text: 'Cache API (Tags/Contexts), BigPipe и Queues', link: '/cms/drupal/cache-api-performance' },
        { text: 'CMI, Recipes, Drush и Каверзные вопросы', link: '/cms/drupal/config-management-recipes-practice' },
      ],
    },
  ],
  '/rust/': [
    { items: [{ text: 'Карта подготовки по Rust', link: '/rust/' }] },
    {
      text: '1. Память, Владение и Типы',
      collapsed: false,
      items: [
        { text: 'Ownership, Borrowing и Lifetimes', link: '/rust/01-memory-ownership-types/ownership-borrowing-lifetimes' },
        { text: 'Smart Pointers (Arc, Mutex, Cow)', link: '/rust/01-memory-ownership-types/smart-pointers-interior-mutability' },
        { text: 'Enums, Option/Result, Traits и Generics', link: '/rust/01-memory-ownership-types/structs-enums-traits-generics' },
      ],
    },
    {
      text: '2. Конкурентность и Tokio',
      collapsed: false,
      items: [
        { text: 'Threads, Channels, Send/Sync и Rayon', link: '/rust/02-concurrency-async-tokio/threads-channels-send-sync' },
        { text: 'Async Futures и рантайм Tokio', link: '/rust/02-concurrency-async-tokio/async-futures-tokio-runtime' },
      ],
    },
    {
      text: '3. Axum, Tower и Базы данных',
      collapsed: false,
      items: [
        { text: 'Axum, Tower Middleware, Serde и Tonic', link: '/rust/03-web-frameworks-data/axum-tower-microservices' },
        { text: 'SQLx (Compile-Time SQL), Redis и Kafka', link: '/rust/03-web-frameworks-data/sqlx-databases-transactions' },
      ],
    },
    {
      text: '4. Официальный фреймворк Laravel Rust',
      collapsed: false,
      items: [
        { text: 'Архитектура, Request Lifecycle, Модели и БД', link: '/rust/04-laravel-rust/architecture-routing-models' },
        { text: 'Inertia.js, Queues, Workflows и Сравнение', link: '/rust/04-laravel-rust/inertia-queues-workflows-practice' },
      ],
    },
    {
      text: '5. Wasm, Production и Практика',
      collapsed: false,
      items: [
        { text: 'WebAssembly (Wasm), FFI и Cargo', link: '/rust/05-wasm-production-practice/webassembly-ffi-tooling' },
        { text: 'Docker, Tracing (OTel) и Тестирование', link: '/rust/05-wasm-production-practice/docker-observability-testing' },
        { text: 'Задачи «Скомпилируется ли код?» и Блиц', link: '/rust/05-wasm-production-practice/interview-puzzles-cheatsheet' },
      ],
    },
  ],
  '/vitepress-reference/': [
    {
      text: 'Справка по синтаксису VitePress',
      collapsed: false,
      items: [
        { text: 'Обзор справки', link: '/vitepress-reference/' },
        { text: 'Примеры Markdown', link: '/vitepress-reference/markdown-examples' },
        { text: 'Примеры Runtime API', link: '/vitepress-reference/api-examples' },
      ],
    },
  ],
}

export default defineConfig({
  base: '/kb-notes/',
  title: 'Senior Software Engineer Interview Notes (FullStack)',
  lastUpdated: true,
  cleanUrls: true,
  markdown: {
    math: true,
  },
  themeConfig: {
    siteTitle: 'Software Engineer Notes',
    search: {
      provider: 'local',
      options: {
        miniSearch: {
          options: {
            extractField: (document, fieldName) => {
              if (fieldName === 'text') {
                const rawTags = document.frontmatter?.tags
                const extra = (Array.isArray(rawTags) ? rawTags : rawTags ? [rawTags] : []).join(' ')
                return extra ? `${document.text || ''} ${extra}`.trim() : document.text
              }
              return document[fieldName]
            },
          },
          searchOptions: {
            boost: { title: 4, titles: 3, text: 1 },
            fuzzy: 0.2,
            prefix: true,
          },
        },
        locales: {
          ru: {
            translations: {
              button: { buttonText: 'Поиск', buttonAriaLabel: 'Поиск' },
              modal: {
                noResultsText: 'Ничего не найдено по запросу',
                resetButtonTitle: 'Сбросить поиск',
                footer: {
                  selectText: 'выбрать',
                  navigateText: 'навигация',
                  closeText: 'закрыть',
                },
              },
            },
          },
        },
      },
    },
    socialLinks: [
      { icon: 'github', link: 'https://github.com/Dziamid-Harbatsevich' },
    ],
  },
  locales: {
    root: {
      label: 'English',
      lang: 'en-US',
      description: 'Architecture, FullStack Engineering (PHP 8.6, Go, JS/TS, Rust), Highload, SQL & System Design Knowledge Base',
      themeConfig: {
        outline: {
          level: 'deep',
          label: 'On this page',
        },
        nav: [
          { text: 'Architecture', link: '/architecture/', activeMatch: '^/architecture/' },
          { text: 'PHP', link: '/php-arch-and-system-design/', activeMatch: '^/php-arch-and-system-design/' },
          { text: 'JS / TS', link: '/js-ts/', activeMatch: '^/js-ts/' },
          { text: 'Go', link: '/go-microservices/', activeMatch: '^/go-microservices/' },
          { text: 'Rust', link: '/rust/', activeMatch: '^/rust/' },
          { text: 'CMS (WP & Drupal)', link: '/cms/', activeMatch: '^/cms/' },
          {
            text: 'Cheatsheets',
            items: [
              { text: 'PHP: Blitz, Gotchas & STAR', link: '/php-arch-and-system-design/07-interview-practice/cheatsheet-behavioral' },
              { text: 'PHP: "What will this output?"', link: '/php-arch-and-system-design/07-interview-practice/php-code-puzzles' },
              { text: 'Go: Blitz & Code Traps', link: '/go-microservices/06-production-practice/interview-puzzles-cheatsheet' },
              { text: 'JS/TS: Blitz & Console Traps', link: '/js-ts/06-architecture-practice/interview-puzzles-cheatsheet' },
              { text: 'Rust: Blitz & Compiler Traps', link: '/rust/05-wasm-production-practice/interview-puzzles-cheatsheet' },
            ],
          },
        ],
        sidebar: enSidebar,
      },
    },
    ru: {
      label: 'Русский',
      lang: 'ru-RU',
      link: '/ru/',
      description: 'База знаний по архитектуре, программированию (PHP 8.6, Go, JS/TS, Rust), Highload, SQL и System Design',
      themeConfig: {
        outline: {
          level: 'deep',
          label: 'На этой странице',
        },
        nav: [
          { text: 'Architecture', link: '/ru/architecture/', activeMatch: '^/ru/architecture/' },
          { text: 'PHP', link: '/ru/php-arch-and-system-design/', activeMatch: '^/ru/php-arch-and-system-design/' },
          { text: 'JS / TS', link: '/ru/js-ts/', activeMatch: '^/ru/js-ts/' },
          { text: 'Go', link: '/ru/go-microservices/', activeMatch: '^/ru/go-microservices/' },
          { text: 'Rust', link: '/ru/rust/', activeMatch: '^/ru/rust/' },
          { text: 'CMS (WP & Drupal)', link: '/ru/cms/', activeMatch: '^/ru/cms/' },
          {
            text: 'Блиц-шпаргалки',
            items: [
              { text: 'PHP: Блиц, Каверзы и STAR', link: '/ru/php-arch-and-system-design/07-interview-practice/cheatsheet-behavioral' },
              { text: 'PHP: Задачи «Что выведет код?»', link: '/ru/php-arch-and-system-design/07-interview-practice/php-code-puzzles' },
              { text: 'Go: Блиц и Ловушки кода', link: '/ru/go-microservices/06-production-practice/interview-puzzles-cheatsheet' },
              { text: 'JS/TS: Блиц и Ловушки консоли', link: '/ru/js-ts/06-architecture-practice/interview-puzzles-cheatsheet' },
              { text: 'Rust: Блиц и Ловушки', link: '/ru/rust/05-wasm-production-practice/interview-puzzles-cheatsheet' },
            ],
          },
        ],
        sidebar: prefixRuSidebar(ruSidebar),
      },
    },
  },
  vite: {
    build: {
      chunkSizeWarningLimit: 1200,
    },
  },
})
