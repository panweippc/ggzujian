# starter — 新项目最小可运行示例

这是一个"从零接入公共包"的完整骨架。它演示了 auth-kit 的全部后端能力和 admin-ui 的四个页面组件。**复制整个 `starter` 目录到你的新项目，改几处配置就能跑。**

## 目录结构

```
starter/
├── server/                # 后端（Node + Express + MySQL）
│   ├── package.json       # 依赖 auth-kit（file: 引用，发包后改包名）
│   ├── .env.example       # 环境变量模板（复制为 .env 并填值）
│   ├── db.sql                # 最小表结构（用户表 + 操作日志表）
│   ├── db-extend-system.sql  # 系统管理扩展表（部门/角色/员工/菜单/权限/通知 + 演示数据）
│   ├── db-extend-common.sql  # 公共组件表（字典/配置/定时任务/会话/IP白名单/TOTP）
│   ├── db-extend-enterprise.sql # 企业级补全表（审计归档/幂等键/回执/分片/数据权限规则）
│   ├── db-extend-platform.sql   # 平台化扩展表（工作流/表单/报表/租户/合规/集成/AI巡检）
│   ├── db-all.sql             # 一次性导入合集（由 npm run sql:bundle 自动生成，勿手改）
│   ├── scripts/sql-files.mjs  # SQL 清单与依赖顺序（迁移/合集共用的唯一数据源）
│   ├── routes/
│   │   ├── system.js         # 系统管理 + 通知 + 安全告警接口
│   │   └── common.js         # 公共组件接口（字典/配置/任务/监控/TOTP）
│   └── server.js             # 完整接线：JWT/验证码/审计/告警/鉴权/登录
└── web/                   # 前端（Vue3 + Vite + Element Plus）
    ├── package.json       # 依赖 admin-ui + echarts/xlsx/quill/qrcode/dompurify
    ├── vite.config.ts     # 关键：让 node_modules 里的 .vue 能被编译
    ├── index.html
    └── src/
        ├── main.ts        # 装拦截器/fetch token/空闲检测
        ├── api.ts         # 请求封装
        ├── config.ts      # ★ 项目品牌/菜单/映射配置（新项目主要改这里）
        ├── router.ts      # 路由 + 守卫
        ├── App.vue        # 全局挂载：搜索/回收站/通知/返回顶部/AI助手
        ├── stores/        # Pinia：user/notifications/tabs
        ├── composables/   # useTheme/useConfirm/useGlobalSearch/useRecycleBin
        ├── components/    # 全局公共组件（见下方清单）
        ├── utils/         # mask / excel / lunarFestival 等纯工具
        ├── assets/styles/ # variables.css + themes.css（三套主题）
        └── views/         # 15 个页面（工作台/系统/日志/安全/消息/组件/监控/配置/任务/文档...）
```

## 三步跑起来

### ① 准备数据库

两种方式**二选一**：全新安装推荐方式 A（零配置）；需要升级/重复执行管控用方式 B（版本化迁移）。

#### 方式 A：直接导入合集 SQL（推荐，零前置配置）

不需要 `.env`，只要能连上 MySQL。命令**必须带** `--default-character-set=utf8mb4`：Windows 下 mysql 客户端默认按 GBK 解读 UTF-8 文件，不加中文会全部变乱码。

```bash
# 1) 建库（库名自行替换）
mysql -u root -p --default-character-set=utf8mb4 -e "CREATE DATABASE IF NOT EXISTS my_project DEFAULT CHARSET utf8mb4;"

# 2) 一次性导入合集（已包含全部 5 个 SQL，按依赖顺序拼好）
mysql -u root -p --default-character-set=utf8mb4 my_project < server/db-all.sql
```

> `db-all.sql` 由 `npm run sql:bundle` 按 `scripts/sql-files.mjs` 的顺序自动生成，**请勿手改**；改了任一源 SQL 后重新生成即可。全部源脚本都是 `CREATE TABLE IF NOT EXISTS` + `INSERT IGNORE`，合集可重复执行，不会覆盖已有数据。
>
> 只想装某个模块（比如跳过演示数据）时，可按 [`scripts/sql-files.mjs`](server/scripts/sql-files.mjs) 的顺序单独导入对应的 `db-extend-*.sql`。
>
> 如果之前导入过但中文乱码：先在 MySQL 里清空演示表（`DELETE FROM dict_items; DELETE FROM app_configs; DELETE FROM scheduled_tasks; DELETE FROM notifications;`），再重跑上面第 2 步。

#### 方式 B：版本化迁移脚本（需先配 .env）

适合后续升级：脚本把每个 SQL 的 checksum 记到 `schema_migrations` 表，已迁移过的自动跳过；只有 SQL 内容变了才重跑。

```bash
cp server/.env.example server/.env
# 编辑 server/.env：至少填 DB_NAME；DB_USER 默认 root，DB_PASSWORD 按本机 MySQL 填写
cd server && npm i
node scripts/migrate.mjs    # 按依赖顺序迁移全部 5 个 SQL；缺 DB_NAME 会直接报错并给出上面的指引
```

> **两种方式建的表完全一样，不要重复执行**。已经用 A 导过库、又想纳入版本管理的，执行一次 B 即可（幂等，只是往 `schema_migrations` 记一笔）。
>
> `db-all.sql` 只是一次性导入入口，**不参与版本化迁移**：`migrate.mjs` 永远读 5 个分文件，不会记录合集的 checksum。

创建管理员（**无默认口令**，密码必须显式提供并通过复杂度校验）：

```bash
cd server && npm i
ADMIN_INIT_PASSWORD='你的强密码' node scripts/init-admin.mjs
# 强密码规则：≥10 位 + 大小写字母 + 数字 + 特殊字符 + 不含用户名 + 不在弱口令表
# 首次登录会强制改密（PASSWORD_FORCE_FIRST_CHANGE=true）
```

### ② 启动后端

```bash
cd server && npm i && npm run dev   # 默认监听 3011，被占用会自动顺延到 3012、3013…
curl http://localhost:3011/api/health   # 真实探测 DB：正常 {"status":"ok","db":"up",...}；DB 异常返回 503 {"status":"degraded","db":"down"}
```

> 后端已把 `dotenv`/`bcryptjs`/`jsonwebtoken` 声明为自己的直接依赖，`cd server && npm i` 一步即可装齐，**不依赖仓库根的 workspaces**。端口从 `.env` 的 `PORT`（默认 3011）起探测，占用则自动 +1（最多 20 个），实际端口写入 `server/.runtime-port.json`，并在控制台打印。

### ③ 启动前端

```bash
cd web && npm i && npm run dev   # 默认监听 3008，被占用会自动顺延
```

> 前端启动时会读取 `server/.runtime-port.json` 拿到后端实际端口；`/api` 代理在**每次请求时动态读取**该文件，所以后端换了端口前端无需重启。两个端口都可分别用 `PORT`（后端）和 `VITE_PORT`（前端）环境变量覆盖。

浏览器打开前端控制台打印的地址（默认 `http://localhost:3008`），用 `admin /` 上一步设置的密码登录。首次登录会**强制跳转到修改密码页**，改完后进入工作台（新手引导页 `/onboarding` 仍保留）。全部功能开箱即用：

- **核心底座**：登录/验证码/限流/锁定、JWT 鉴权、个人中心、修改密码、退出登录
- **系统管理**：用户/角色/数据备份（真实后端），菜单/权限（占位）
- **消息中心**：顶栏铃铛（未读角标 + 浏览器通知 + 标题闪烁）+ 独立消息页（`/messages`）
- **操作日志**：可展开变更 diff + 审计导出（带脱敏策略）
- **公共组件演示**（`/components`）：通用 CRUD 表格、数据字典选择器、富文本、图片裁剪、Excel 导入导出
- **体验**：三套主题（紫蓝/亮色/暗色）、布局设置抽屉、多标签页导航、返回顶部、AI 助手悬浮球
- **安全**（`/security`）：TOTP 二次验证、会话管理（踢下线）、IP 白名单、脱敏策略
- **运维**：系统监控（`/monitor`）、配置中心（`/config`）、定时任务（`/tasks`）、接口文档（`/api-docs`）
- **基础数据与标准**（`/base-data`）：组织机构/行政区划/行业分类树形维护、字典分类与缓存/批量接口、代码化数据标准体检（`node scripts/check-standards.mjs`）
- **统一接入**：文件服务（`/files`，前端可热切换驱动、配置入库即时生效）、消息通道（`/message-channels`）、数据访问适配层（`DB_DRIVER`，预留国产库/NoSQL/时序）
- **全留痕**：网关自动审计所有写操作（含未埋点接口）+ 手动审计自动去重；日志哈希链防篡改（`/api/audit/verify-chain`）、归档（`/api/audit/archive`）、增强查询（`/api/audit/logs/enhanced`）、危险操作 webhook 告警
- **回收站**：顶栏 ♻，删除的文件/记录进回收站，保留 30 天（可配 `RECYCLE_KEEP_DAYS`）自动清除，支持恢复/彻底清除；后端 `/api/recycle-bin*`
- **网关运维与可观测**：`/metrics`（Prometheus 文本指标：网关请求/慢请求/接口耗时错误 + Node.js 内存/CPU/事件循环 + 系统负载 + 实例信息）、Grafana 面板（docker-compose 一键起，自动加载）、`/api/api-docs.json`（自动生成接口清单）、维护模式开关、写接口幂等键（`Idempotency-Key` 请求头）、版本响应头
- **工程化**：`npm test`（Vitest，73 用例：登录/鉴权/权限三条关键路径 + Excel/签章/SSE/预览/Cron 底座）、`node scripts/migrate.mjs`（版本化迁移）、`npm run sql:bundle`（生成一次性导入合集）、Dockerfile + docker-compose 一键起、组件与接口文档（`/component-docs`）、配置推送（dev→prod）
- **平台化**（`/workflow`、`/platform`、`/ai-ops`、`/low-code`）：工作流引擎（流程定义/发起/待办/审批）、表单设计器、报表 BI、多租户与套餐、数据分级与字段加密、委托授权、事件订阅 Webhook、ETL 管线、开放平台 API 密钥；稳定性（熔断/缓存/特性开关）、可观测（trace/结构化日志/UEBA）、AI 助手（聊天/RAG/NL2SQL/智能巡检）、低代码搭建器

> 平台化能力**默认全部走本地实现、零外部依赖**：缓存=内存 LRU、事件总线=内存、加密=AES-256-GCM、AI=内置演示、trace=内存环形缓冲。在 `.env` 填 `REDIS_URL`/`MQ_URL`/`KMS_URL`/`LLM_API_URL`/`OTLP_ENDPOINT`/`VECTOR_DB_URL` 后切换到对应真实适配器（适配器骨架在 `server/services/platform.js`，未接入真实驱动时明确提示，不静默降级）。
>
> **外部资源配置位已全部预声明**（见 `server/.env.example`），分三类：① 开箱即用（缓存/事件/加密/LLM/trace/文件 local/数据库）；② 有配置位但适配器为占位（`REDIS_URL`/`MQ_URL`/`KMS_URL`/`OTLP_ENDPOINT`/`VECTOR_DB_URL`，填入后会明确提示未接入真实驱动）；③ 仅预留配置位、尚未接入驱动（`ELK_URL`/`KIBANA_URL`/`JAEGER_URL`/`SENTRY_DSN` 与对象存储 `MINIO_*`/`OSS_*`）。第②③类需要对应外部服务与 SDK 适配器才能生效，配置位本身不会静默降级或报错。

### 密码安全策略（已实现）

| 策略 | 默认值 | 配置 / 说明 |
|---|---|---|
| 登录失败锁定 | 5 次 / 15 分钟 | `LOGIN_MAX_FAILS` / `LOGIN_LOCK_MS`，内存计数（多实例需接 Redis 共享状态） |
| IP 限流 | 全局 300/min、写 60/min、登录 10/15min | `RATE_MAX` / `RATE_WINDOW_MS` / `WRITE_RATE_MAX` / `LOGIN_RATE_MAX` |
| 验证码 | 强制，5 分钟有效 | 一次性消费，登录前校验 |
| 密码复杂度 | ≥10 位 + 大小写 + 数字 + 特殊字符 | 弱口令表 + 不含用户名；`auth-kit validatePassword` 前后端同规则 |
| 无默认口令 | 强制 | 管理员只能经 `init-admin.mjs` 显式设置强口令，文档/UI 不含演示口令 |
| 首次登录强制改密 | 开启 | `PASSWORD_FORCE_FIRST_CHANGE`，新建/重置账号 `must_change_password=1`，服务端网关拦截 |
| 密码有效期 | 90 天 | `PASSWORD_MAX_AGE_DAYS`，过期后强制改密，`0` 关闭 |
| 历史密码不可复用 | 最近 5 次 | `PASSWORD_HISTORY_COUNT` + `password_history` 表，`0` 关闭 |
| 密码哈希 | bcrypt 10 轮 | 改密/重置均使旧 token 失效并清会话；TOTP 端点已具备但登录流程不强制 |

自动化核验：`npm run check:password-policy`（CI 门禁阻断）；`npm run check:compliance` 同步输出密码策略控制点。

### 代码层安全加固

| 项 | 实现 | 证据 |
|---|---|---|
| XSS | 全局搜索高亮进 `v-html` 前先 HTML 实体转义，仅插入受控 `<mark>` | `GlobalSearchModal.vue` 的 `escapeHtml` |
| SVG 预览安全 | SVG 上传时剥离 `script`/`on*`/外链，预览时套 `Content-Security-Policy: sandbox` | `services/file-preview.js` 的 `sanitizeSvg`/`svgPreviewHeaders` |
| CSRF | Bearer token 认证（localStorage + 请求头），不使用 Cookie，经典 CSRF 不适用；`CORS_ORIGINS` 可收敛来源 | `SECURITY.md` 一·五节 |
| 优雅关闭 | SIGTERM/SIGINT 停止 accept → 排空在途 → 关连接池，`SHUTDOWN_TIMEOUT_MS` 兜底 | `server.js` 的 `gracefulShutdown` |
| IDOR 防护 | 异步导出任务按 `requestedBy` 归属隔离，管理员可访问全部 | `routes/capabilities.js` 的 `assertJobOwner` |
| 熔断/超时 | 出站超时/重试/冷却参数全部走 env 配置，无硬编码 | `.env.example` 的 `EXTERNAL_API_*`/`WEBHOOK_*` |

自动化核验：`npm run check:security-hardening`（29 项静态闭环，CI 门禁阻断；前端「安全自检」面板同步可见）。

### 能力治理（可选启停 + 使用感知）

底座把"有哪些功能、能否关闭、是否被用"做成了一套闭环，解决"AI 开发完一版后不知道底座哪些能力用到了、哪些没用"的问题：

| 能力 | 说明 | 入口 |
|---|---|---|
| 能力注册表 | `shared/capabilities.json` 单一数据源，声明每个能力的菜单路径/路由/API 前缀/依赖包/是否可关；新增能力改这里 + 同步 router/config | `shared/capabilities.json` |
| 可选启停 | 管理员在「设置抽屉 → 能力开关」或「能力使用看板」关闭可选能力，菜单与路由即时隐藏；core 能力不可关；fail-open（接口异常全放行） | `/capability-usage`、`POST /api/capabilities/:id/toggle` |
| 使用感知（静态） | 扫源码判定每个能力接线完整性与 API/包消费，报告哪些在用、哪些是裁剪候选 | `npm run cap:report` → `docs/能力使用报告.md` |
| 使用感知（运行时） | 网关按能力 API 前缀聚合命中量（内存滚动窗口，重启清零），落在能力看板 | `/api/capabilities/usage` |

自动化核验：`npm run check:capability-usage`（接线断裂默认告警、strict 阻断，CI 门禁；前端「安全自检」面板同步可见）。feature flag 开关写入 `app_configs` 的 `feature.cap.<id>`，与既有 `createFeatureFlags` 打通。

### 监控栈（Prometheus + Grafana，可选）

后端 `/metrics` 已内置 Prometheus 文本指标，无需外部依赖即可用 curl 查看。要配可视化面板，用 docker-compose 一键起 Prometheus + Grafana：

```bash
# 首次准备密钥（必填，无弱默认值）
cp .env.docker.example .env   # 填写 DB_PASSWORD / JWT_SECRET / SIGN_SECRET / GRAFANA_ADMIN_PASSWORD

# 本地开发（暴露 3306/9090/3000 便于调试）
docker compose up -d
# Prometheus: http://localhost:9090   （已配好抓 app:3011/metrics）
# Grafana:    http://localhost:3000   （账号见 .env 的 GRAFANA_ADMIN_*）

# 生产（安全基线：数据库/监控端口均不映射公网，仅 app:3011 供反代）
docker compose -f docker-compose.base.yml -f docker-compose.prod.yml up -d
```

登录 Grafana 后「Dashboards」里已有 Starter 服务监控总览，无需手动导入。镜像以非 root 用户运行，app 带 `/api/health` 健康检查。

配置文件都在 `monitoring/`：`prometheus.yml`（抓取目标）、`grafana/provisioning/`（数据源 + 面板自动加载）、`grafana/dashboards/starter-dashboard.json`（10 个面板：请求量/慢请求/接口耗时/错误率/内存/CPU/负载/事件循环延迟等）。若已有自建 Prometheus，直接把抓取目标指向你的后端 `/metrics` 即可，面板 JSON 可单独导入。

### 开发效率底座（7 项补强）

| 能力 | 入口 | 说明 |
|---|---|---|
| 测试体系 | `cd server && npm test` | Vitest 73 用例：登录（验证码/密码/锁定/密钥轮换）、鉴权（白名单/伪造 token/改密/换设备）、权限（角色拒绝）+ 各底座单测 |
| CRUD 生成器 | `node scripts/generate-crud.mjs --sql server/db.sql --table products`（或 `--config scripts/entities/product.json`） | 从表结构/实体定义生成后端 CRUD 路由 + 前端 CrudPanel 页面 + SQL；加 `--register` 一键接线（自动挂路由/菜单/导览/Excel schema，幂等可重复执行） |
| Excel 导入导出 | `/api/excel/{template,check,import,export}/:key` | schema 注册式：模板下载、字段校验（必填/类型/枚举/范围/正则）、错误行回显、事务导入全回滚；新增实体只需在 `routes/excel.js` 的 `SCHEMAS` 加一项 |
| 电子签章 | `/api/signatures/*`、`/api/seals` | SHA-256 文档摘要 + HMAC-SHA256 签名 + 常量时间验签 + 撤销；`db-extend-signature.sql` 迁移；CA 级签名需接 KMS（预留 `KMS_URL`） |
| SSE 实时推送 | `GET /api/sse/notifications?token=...` | 消息中心 EventSource 替换轮询：发送站内信即推，断线回退低频轮询并自动重连；`/api/sse/stats` 看连接数；心跳 25s |
| 文件在线预览 | `/api/files/:key/preview-policy`、`/preview` | 图片/PDF/TXT/MD/CSV/JSON 内联；Office 需配 `CONVERT_URL`（LibreOffice/OnlyOffice），未配置时接口明确 501 提示下载，不静默失败 |
| 任务可视化配置 | `/tasks` 页 + `CronEditor.vue` + `POST /api/cron/preview` | 快捷预设 + 分段选择 + 人类可读描述 + 下次执行时间预览；任务列表「执行日志」回溯 `task_execution_history` |

> 测试命令在 `server/` 目录执行（`npm test` / `npm run test:watch` / `npm run test:coverage`）。

### 工程化与安全加固

- **CI/CD**（方案 C）：`.github/actions/starter-check`（公共门禁）+ `.github/workflows/ci.yml`（PR/push 自动跑测试+构建+镜像）；Jenkins 用仓库内 `ci/pipeline.groovy` 公共模板 + 根目录薄 `Jenkinsfile`，新项目接入见 `ci/README.md`。
- **Docker**（方案 A）：`docker-compose.base.yml`（安全基线，密钥必填、管理端口不暴露）+ `docker-compose.prod.yml`（生产覆盖：资源限制/日志滚动/no-new-privileges）+ 默认 `docker-compose.yml`（本地开发）。Dockerfile 非 root 运行。
- **安全**：8 处重复的 `adminOnly` 统一到 `server/middleware/role.js`；签章密钥独立 `SIGN_SECRET`；helmet 安全响应头（CSP 关闭，由前端管控）。依赖漏洞修复见 `server/SECURITY.md`。

### 自动化工具箱（一致性 / 编排 / 门禁）

所有命令在对应目录执行（`scripts/` 下除标注外均在 `server/`）。npm script 入口见 `server/package.json`。

**门禁类（已接入 GitHub Actions + Jenkins，提交即跑）**

| 命令 | 作用 |
|---|---|
| `node scripts/check-consistency.mjs`（starter 根目录） | 菜单/路由/导览/i18n 四方一致性 + 悬挂路由扫描；防「新增菜单漏导览」「字典漏 key 白屏」复发 |
| `cd server && node scripts/check-env.mjs` | 扫 `process.env.X` 对照 `.env.example`，检出未声明项与内置变量误报 |
| `cd server && node scripts/check-compat.mjs --driver postgres` | 业务 SQL 方言兼容扫描（见下节） |
| `cd server && node scripts/check-audit.mjs --level critical --omit dev --allow-list xlsx` | npm audit 阈值门禁，可豁免已评估漏洞 |
| `cd server && node scripts/check-secrets.mjs` | 硬编码密钥/口令/私钥扫描（高危阻断，`--strict` 连可疑项也阻断） |
| `cd server && node scripts/check-code-quality.mjs` | 冗余代码审查：重复块/超长函数/死导出/TODO/console.log（`--strict` 阻断） |
| `cd server && node scripts/check-compliance.mjs` | 等保 2.0 三级技术项自查（`--level 二级` 切基线；`--out ../../docs/等保证据包.md` 导出证据包）；**自查非测评** |
| `cd server && node scripts/check-level3.mjs` | 等保三级**专属**控制点闭环：IP 自动阻断 / 审计防篡改 / 密钥轮换 / 多因素 / 剩余信息保护；制度配合项标 manual |
| `cd server && npm run check:api-integration` | 出站客户端 / 开放平台 / Webhook 双向接线与配置位核验 |
| `cd server && npm run check:menu-sync` | 菜单↔导览同步等一致性核验（与 starter 根目录脚本同源） |
| `cd server && npm run check:all` | 一次跑齐四道阻断门禁 + 全部扩展项（含菜单一致性与接口对接） |

**生成 / 编排类（按需手动执行）**

| 命令 | 作用 |
|---|---|
| `node scripts/generate-crud.mjs --config scripts/entities/product.json --register` | CRUD 一键生成 + 自动注册，幂等 |
| `cd server && node scripts/init-admin.mjs --password <pwd> --dry-run` | 管理员初始化：bcrypt 哈希后幂等 upsert，去掉 `--dry-run` 实际写入；`--force-reset` 强制重置 |
| `cd server && node scripts/backup-orchestrator.mjs --dry-run` | 备份全链路编排：dump → manifest 校验 → 加密 → 异地复制 → 过期清理，可挂 cron |
| `cd server && node scripts/rotate-secrets.mjs --key data` | 密钥统一轮换协调器：字段密文轮换 + JWT/SIGN 轮换指引，`--key` 选 jwt/sign/data/backup |
| `cd server && node scripts/generate-openapi.mjs` | 从路由源码生成 OpenAPI 3.0 规范（`--check` 校验幂等） |
| `cd server && node scripts/check-schema-drift.mjs --dry-run` | 比对库实际结构与 `db-all.sql` 声明，出 diff（`--dry-run` 只解析 SQL 不连库） |
| `cd server && node scripts/generate-demo-data.mjs --table employees --rows 20` | 零依赖演示数据生成（种子可复现，自动跳过 users/审计/敏感表）；`--list` 看可生成表 |

> CRUD 生成器 `--register` 与一致性门禁闭环：生成时自动同步 `SIDE_MENUS` / `LOGIN_MODULES` / `router.ts` / Excel `SCHEMAS`，再由门禁校验无漂移。

> ⚠️ **等保自查边界**：`check-compliance.mjs` 只做技术项**预检自查**，输出 ✓（自动核验通过）/ ✗（缺失）/ ⚠（需人工确认）；管理制度、物理安全、定级备案等不在代码层检测范围，**不构成等保测评结论**，正式测评须由有资质机构出具。密钥扫描与密钥的管理制度是两回事，弱口令仍需在 `.env` 层治理（见 `check-env.mjs`）。

**前端一键安全自检（管理端）**

等保技术项证据包由 CI 导出到 [`docs/等保证据包.md`](../../docs/等保证据包.md)；9 项技术材料与 6 类管理材料模板见 [`docs/等保材料清单与模板.md`](../../docs/等保材料清单与模板.md)，多框架差距见 [`docs/安全等级框架对照表.md`](../../docs/安全等级框架对照表.md)。

**会话超时与审计留存（等保三级易漏两项，均已落地）**
- 会话超时：前端 `startIdleDetector` 空闲 30 分钟自动清 token/localStorage 并跳登录，阈值可用 `VITE_SESSION_IDLE_MINUTES` 调整（见 `web/.env.example`）。
- 审计留存：`AUDIT_RETENTION_DAYS=180` + `audit-retention` 定时归档，先写 gzip + sha256 manifest 再从主表删除；审计链看板可查看策略、手动执行与归档文件。`check-audit-retention.mjs` 自动核验接线，生产实际执行结果仍需真机核验（manual）。

**等保三级专属加固（已落地，详见 `check-level3.mjs`）**
- 入侵防范：账号失败锁定之外新增 **IP 维度自动阻断**（`services/intrusion-guard.js`）——同 IP 跨账号喷洒达 `INTRUSION_IP_MAX_FAILS`（默认 20）自动封锁 `INTRUSION_IP_BLOCK_MS`（默认 30 分钟），触发安全告警，认证成功清累计避免误封；账号锁定统计不到轮换账号，二者互补。
- 审计防篡改：`audit-chain.js` SHA256 哈希链 + 串行锁；外部存证/第三方时间戳防内部重算属制度项，显式 manual。
- 密钥管理：5 类密钥独立配置 + `PREVIOUS` 轮换位 + 生产未独立配 `SIGN_SECRET` 拒绝启动；保管台账属人工材料。
- 剩余信息保护：登出精确踢会话 + 过期会话清除 + 前端清 token/localStorage。
- 强制多因素策略、生产 HTTPS、恢复演练：需安全策略/部署/制度配合，显式 manual，不静默通过。

**接口对接预留（双向，默认关闭）**

- 入站：`OPEN_API_ENABLED=true` 后开放 `/api/open/ping`、`/api/open/capabilities`、`/api/open/echo`，API Key + scope 鉴权（可选 HMAC 防重放）与每 Key 配额；Webhook 回调 `/api/open/webhook/:eventKey` 按 HMAC 签名或共享令牌校验，重复投递复用全局幂等中间件。
- 出站：`services/external-client.js` 统一超时/重试/鉴权/URL 脱敏/审计留痕，管理端 `POST /api/cap/external/probe` 做连通性探测；Webhook 出站默认演示模式，`WEBHOOK_ENABLED=true` 后真实投递并带签名头。
- 就绪探针：`/api/ready` 检查 DB 与关键配置，异常返回 503（供 K8s readiness / 发布灰度）；外部依赖连通性不拖慢探针，仍用探测接口手动验证。
- 双向对接步骤、鉴权示例与错误码见 [docs/接口对接指南.md](../../docs/接口对接指南.md)；真实外部平台联调、网络白名单与生产密钥交接为 manual。

**组织作用域与断点续传（第一批公共基座）**
- 组织绑定：`user_org_bindings` 支持一人多组织（镇账号绑镇 code 展开全镇、村账号绑村 code 仅本村、额外绑其它村即跨村授权）；`GET /api/org/my-scope` 自查可见组织，管理端 `POST/DELETE /api/org/bindings` 绑定/解绑。`req.orgScope` 在鉴权后注入，未绑定按 fail-closed 返回空集合（管理员显式放行）。**行级过滤自动注入在第二批接入**；具体村镇名录与授权审批流属项目配置。
- 断点续传：`/api/files/upload/init|status|chunk|complete` 四件套，md5 秒传、分片幂等（重复片不虚增计数）、过期会话定时清理；前端 `web/src/utils/resumable-upload.ts` 提供指数退避重试（300ms→2.4s、4 次、±20% 抖动）与 localStorage 断点记忆，文件服务页可切换「续传」模式。真实弱网与 MinIO/OSS 分片联调为 manual。

**行级数据权限与按辖区分发（第二批，fail-closed）**
- 自动注入：业务路由继续用 `req.app.locals.pool`（已包装为作用域连接池），命中 `ORG_SCOPED_TABLES`（默认 `scope_demo_records,notifications`）的 SELECT/UPDATE/DELETE 自动追加 `orgId IN(可见组织)`，接口零手写。镇账号绑镇 code 展开全镇、村账号仅本村、多绑即跨村授权；未绑定组织查不到数据（管理员放行）。异步导出在提交时捕获作用域快照，worker 回放，杜绝「列表过滤、导出全量」。`GET /api/org/demo-records` 可验证。
- 项目接法：业务表加 `orgId VARCHAR(64)` 列并在 `server.js` 的 `ORG_SCOPED_TABLES` 登记即可自动生效。
- 按辖区分发：`notification_rules.recipients` 支持 `role:网格员@org:{data}`、`role:书记@org:V2`、`user:zhangsan@org:{data}`，`{data}` 由事件数据所属组织替换；桥接器从 `req.orgScope` 透传组织上下文。缺组织上下文或无成员时跳过而不误发全员/admin（fail-closed）；原 `用户名 / role:admin / *` 语法保持兼容。真实角色名录、超期通知策略属项目配置（manual）。

**第二批 16 项业务/运维/数据/安全/体验功能（2026-12）**
- 业务：审批中心（工作流待办 + 结果回传）、公告管理、组织通讯录、日程日历。
- 运维：日志检索（模块/动作/TraceID + 文件尾）、链路追踪（Span 瀑布 + 采样策略）、服务健康聚合（平台/DB/熔断/缓存一屏）。
- 数据：报表设计器、数据库连接管理（9 方言）、数据归档管理（冷热分层 + 先归档后清除）。
- 安全：密钥轮换看板（台账元数据）、双因素强制策略（配置中心 + TOTP 状态）、审计时间线回放（快照 + 增强日志）、权限申请审批闭环。
- 体验：主题编辑器（在线调色 + CSS 变量）、首页卡片编排（标题/路由/列宽/排序）。
- 实现：审批/通讯录/日志/追踪/健康/归档/双因素/审计回放复用已有 API；公告/日程/报表/连接/密钥/权限申请/首页卡片走通用 `module-data` 基座（`server/routes/modules-data.js`，落 `app_configs`，零 DB 迁移，`/api/modules/:module` CRUD + seed）。前端统一组件 `GenericModuleView.vue` 配置驱动表格/表单/筛选/统计。
- 接线：16 项已同步 `SIDE_MENUS` + `LOGIN_MODULES` + `router.ts` + `capabilities.json`（共 40 项能力）；`npm run check:new-modules` 核验五处接线，`npm run check:capability-usage` 核验注册表使用，均接入 CI。

侧边栏「安全自检」页把密钥扫描、冗余代码审查、等保技术项自查集中到一个界面：管理员可勾选执行或「一键执行全部」，并可切换等保二级/三级基线。结果与 CI 门禁使用**同一脚本、同一口径**（页面展示的是脚本的 `--json` 输出），属于按需自查入口，不替代 CI 阻断。

| 接口 | 作用 |
|---|---|
| `GET /api/security/checks` | 列出可用检测项与可选基线（仅管理员） |
| `POST /api/security/run` | 执行选中项，body：`{ "checks": ["secrets","quality","compliance"], "level": "三级" }` |

安全边界：仅管理员可调用；检测项 id 走固定白名单，脚本路径与参数不可由请求指定；`execFile` 直接启动 Node 子进程、不经过 shell，杜绝命令注入；每用户+IP 限频、全局单并发、单次超时（按检测项分级）、stderr 不回传；每次执行写操作审计。**生产环境默认关闭**，需显式设置 `SECURITY_UI_ENABLED=true` 才启用；`SECURITY_UI_TIMEOUT_MS` / `SECURITY_UI_RATE_MAX` / `SECURITY_UI_RATE_WINDOW_MS` 可调。页面结果与脚本自查一样，不构成等保测评结论。

**31 项检测清单（页面可勾选执行，CI 自动跑）**

| # | 检测项 | 默认口径 |
|---|---|---|
| 1 | 硬编码密钥扫描 | 高危阻断 |
| 2 | 冗余代码审查 | 仅告警 |
| 3 | 等保合规自查 | 缺失阻断，人工项提示；`--out` 导出证据包 |
| 3b | 等保三级专项核验 | IP 自动阻断 / 审计防篡改 / 密钥轮换 / 多因素 / 剩余信息；manual 项不静默通过 |
| 3c | 第二批功能接线核验 | 审批/公告/通讯录/日程/日志检索/链路追踪/健康/报表/连接/归档/密钥/双因素/审计回放/权限申请/主题/首页编排共 16 项的 view/路由/菜单/导览/注册表接线；断裂阻断 |
| 4 | API 暴露面自查 | 公开写接口阻断 |
| 5 | 配置基线漂移检测 | 实际 `.env` 弱值阻断（CI 无 `.env` 标人工） |
| 6 | SQL 危险拼接扫描 | 请求对象插值阻断，其余提示 |
| 7 | 测试覆盖率门禁 | 启发式比例告警；装 provider 后可升级真实覆盖率 |
| 8 | SBOM 与许可证合规 | GPL/AGPL/SSPL 阻断，支持 `--out` 导出 CycloneDX（CI 落盘至 `docs/sbom.json`） |
| 9 | 数据分类分级扫描 | PII 漏登记告警 |
| 10 | 权限矩阵一致性 | 管理页免 RBAC 阻断 |
| 11 | 备份可恢复性演练 | 完整性失败阻断；无备份标人工 |
| 12 | 圈复杂度门禁 | 超阈值 3 倍阻断（历史基线仅提示） |
| 13 | 未使用依赖扫描 | 静态缺依赖阻断，动态导入提示 |
| 14 | TypeScript 严格度门禁 | 缺 tsconfig / 大量 any 提示 |
| 15 | 前后端接口契约校验 | 路径存在性、响应包络、开放接口鉴权与开关；真实联调标人工 |
| 16 | 日志与轮转门禁 | 绕过 `logs/` 直写阻断 |
| 17 | 列表倒序门禁 | 数据列表正序且无理由阻断 |
| 18 | UI 公共设置门禁 | 九项 UI 约定绕过告警 |
| 19 | 错误码一致性 | 字符串码/非包络响应阻断，health 例外 |
| 20 | 进程状态后端门禁 | 内存态标人工，多实例部署需注入共享后端 |
| 21 | 新增能力一致性门禁 | 服务/路由/SQL/前端/菜单导览接线缺失阻断，环境项标人工 |
| 22 | 许可证基座门禁 | LICENSE/NOTICE/自有包 MIT 一致性；GPL/AGPL 阻断；缺声明告警可豁免；法律结论标人工 |
| 23 | 审计留存≥180天门禁 | AUDIT_RETENTION_DAYS≥180、先归档后 purge、定时启动与看板接线；生产执行结果标人工 |
| 24 | 菜单导览一致性门禁 | SIDE_MENUS ↔ LOGIN_MODULES、路由悬挂、i18n key、t() 引用；`--strict` 连告警也阻断 |
| 25 | 接口对接接线门禁 | 出站客户端 / 开放平台 / Webhook 双向接线与配置位；真实外部联调与密钥交接标人工 |
| 26 | 组织作用域基座门禁 | 用户↔组织绑定 / 树展开 / fail-closed / 上下文与 API 接线；真实村镇名录与授权审批流标人工 |
| 27 | 断点续传与弱网重试门禁 | init/status/chunk/complete + 秒传 + 幂等计数 + 前端指数退避；真实弱网与对象存储标人工 |
| 28 | 行级数据权限门禁 | 作用域连接池自动注入 / fail-closed / JOIN 参数补齐 / 导出继承 / 业务表 orgId；项目业务表登记标人工 |
| 29 | 消息按辖区分发门禁 | role@org / user@org 动态收件人、组织上下文传递、fail-closed 不误发全员；真实角色名录标人工 |

全部脚本零依赖、支持 `--json` / `--strict`，已接入 GitHub Actions 与 Jenkins。前端页面从后端动态读取检测项列表，**新增检测只需在 `security-check.js` 白名单登记并接一行 CI 命令，无需改页面**。`npm run check:extended` 可一次跑齐扩展项，`npm run check:all` 已包含。

> 底座约定：新增功能优先接入自动化门禁与前端面板，能自动核验的不留人工步骤；确实需要环境/制度配合的项（如真实数据库恢复演练、等保测评）必须显式标注为"人工"，不得静默通过。

### 许可证与授权

本仓库以 MIT License 授权（见根 `LICENSE`），第三方组件摘要见根 `NOTICE`。
授权范围、二次开发与商用边界、署名保留、客户交付模板见 [docs/许可证与授权说明.md](../../docs/许可证与授权说明.md)。
CI 生成 CycloneDX SBOM 至 `docs/sbom.json`；最终法律结论与合同知识产权条款需法务复核（manual）。

### 数据安全（方案 C）与多数据库兼容（方案 A）

**数据安全 C —— 三层闭环**

| 层 | 落地 | 用法 |
|---|---|---|
| 字段级加解密 | `services/field-crypto.js`（AES-256-GCM + 密钥轮换）、`services/sensitive-fields.js`（注册表） | employees 的手机/身份证/邮箱/地址等写库前加密、读库后解密；非全量数据范围再脱敏。存量明文：`node scripts/migrate-encrypt-fields.mjs --dry-run` 预演，确认后去掉 `--dry-run` 执行；旧密钥密文加 `--rotate` 迁移 |
| 查询出口分级 | `POST /api/data-export/request` → 管理员 `POST /api/data-export/approvals/:no/approve` → `GET /api/excel/export/:key?approvalNo=...` | 中/高风险模板必须先审批，审批单一性消费；导出 xlsx 自动附「导出信息」水印 sheet，申请/审批/导出全程审计。`EXPORT_POLICY=medium` 为默认阈值 |
| 备份完整性 | `services/backup-security.js` + `db-extend-data-security.sql` | 每次备份产出 `.manifest.json`（SHA-256/表数/行数）；`GET /api/backups/:file/verify` 依次校验落盘哈希、解密后哈希、SQL 干跑；恢复前强制校验且自动留快照，并要求二次密码 |

备份可选 AES-256-GCM 加密落盘（`BACKUP_ENCRYPT_KEY`）、异地复制（`BACKUP_REMOTE_DIR`）、过期清理（`BACKUP_RETENTION_DAYS`）。密钥缺失时明确拒绝校验/解密，不会静默按明文处理。

**多数据库 A —— PostgreSQL 协议栈 + 全国产库方言兼容**

- **一套 SQL 跑多种库**：`DB_DRIVER=postgres/kingbase/opengauss/dameng` 走 `pg` 真驱动（国产库 PG 兼容模式），业务 SQL 仍按 MySQL 风格书写，`services/pg-compat.js` 按方言自动改写：
  - `ON DUPLICATE KEY UPDATE` → `ON CONFLICT (唯一键) DO UPDATE SET …=EXCLUDED.…`（唯一键登记表在 `services/dialects.js` 的 `UPSERT_KEYS`）
  - `INSERT IGNORE` → `ON CONFLICT DO NOTHING`；`GROUP_CONCAT` → `STRING_AGG`/`LISTAGG`（按方言）；`DATABASE()`/`IFNULL()` → PG 等价写法
  - 反引号标识符、`?` 占位符、INSERT `RETURNING *` 提取 insertId、事务 BEGIN/COMMIT/ROLLBACK 全部兼容，路由零改动
  - 无法安全改写的语法（`SHOW` / `STRAIGHT_JOIN` / `REPLACE INTO` 等）明确报错；未登记唯一键的 upsert 表也明确报错并提示补登记——不静默产出错误结果
- **自动识别数据库**：`DB_DRIVER=auto`（或留空）时按连接串 scheme / 端口推断协议族，连上后用 `version()` 识别真实驱动（人大金仓/openGauss/达梦/PostgreSQL/MySQL），识别不出明确报错并打印原始版本串。`DB_STRICT_DRIVER_MATCH=true` 可在配置与识别不一致时启动失败。
- **启动自检**：连库后跑冒烟 SQL（连接 / 版本 / 函数 / upsert / 分页），每条都经兼容层转换，失败时指出「哪个方言 + 哪条 SQL」。`DB_STRICT_BOOT=true` 让生产启动失败；`DB_SKIP_COMPAT_CHECK=true` 紧急情况跳过。
- **国产库建库脚本**：`node scripts/generate-dialect-ddl.mjs` 从 MySQL 源脚本生成 `sql/dialect/{postgres,kingbase,opengauss,dameng}.sql`（自增/类型/注释/索引/表选项全部转换）。CI 用 `--check` 保证生成脚本与源脚本同步。
- **CI 静态门禁**：`node scripts/check-compat.mjs --driver postgres` 扫描业务 SQL，阻断无法兼容的语法与未登记的 upsert 表，把"上线才报错"提前到提交阶段。已接入 GitHub Actions 与 Jenkins 模板。
- 备份/恢复按驱动分发到 `services/db-backup.js`；`mongodb` / `influxdb` 仍为占位适配器（非关系型，现有 SQL 路由不适用），未接入即明确报错，不做假兼容。

> ⚠️ **真机验证边界**：当前无国产库真机环境，以上方言改写/自动识别规则已通过 mock 单测与静态门禁，但**尚未在人大金仓/openGauss/达梦实例上实跑**。首次上线前请在小库演练；若某库 `version()` 串不在识别表或某语法改写不符，按报错提示在 `db-compat-check.js`（VERSION_RULES）或 `pg-compat.js`（改写规则）补充即可，无需改业务代码。

> 扩展表脚本都带演示数据（部门/角色/员工 + 2 条通知 + 字典 + 配置项 + 3 个任务），登录后即可看到效果。创建备份、添加用户、修改密码等操作会自动推送通知。

> **TOTP 说明**：骨架提供完整的绑定/启用/关闭接口与 UI，但**默认不在登录流程强制校验**（避免锁死演示账号）。真实项目在 `server.js` 登录逻辑里按 `/api/totp/status` 的 `enabled` 决定是否要求输入动态码。

## 新项目要改哪里

| 想改的东西 | 改哪个文件 |
|---|---|
| 项目名/Logo/主色 | `web/src/config.ts` |
| 后端接口地址 | `web/src/api.ts`、`server/server.js` 业务路由 |
| 用户表结构 | `server/db.sql` + `server/server.js` 里的 SQL 和 `findUserByUsername` |
| 页面字段/列 | `web/src/views/HomeView.vue` 里的 `userConfig` / `logConfig` |
| 品牌增强（天气/公告等） | `LoginView.vue` 的 `#extra` 插槽 |
| 通知类型（图标/颜色/文案） | `web/src/config.ts` 的 `NOTIFICATION_TYPES` + 后端 `system.js` 的 `pushNotification()` |
| 全局公共组件 | `web/src/components/`（搜索/回收站/通知铃铛），在 `App.vue` / `MainLayout.vue` 挂载 |
| JWT 密钥/数据库密码 | `server/.env`（绝不入库） |

### 安全能力（全栈自带）

| 能力 | 位置 | 说明 |
|---|---|---|
| 全局确认弹窗 | `composables/useConfirm.ts` | `confirmDanger()` 收集当前密码，配合后端 `verifyAdminPassword` 做高危操作二次验证；`confirmAction()` 普通确认 |
| 密码强度组件 | `components/PasswordStrength.vue` | 实时强度条 + 规则清单（可校验不含用户名），`ChangePasswordView` / 安全设置页复用 |
| 安全设置页 | `views/SecuritySettingsView.vue` | 安全状态总览 + 改密/个人中心/安全监控入口 + 密码强度自测，路由 `/security` |
| 登录失败锁定 | `server.js` | 连续失败 `LOGIN_MAX_FAILS`(5) 次锁定 `LOGIN_LOCK_MS`(15min)，返回 423 + retryAfterMin；失败次数前端提示剩余额度；内存计数，生产换 Redis |
| 敏感信息脱敏 | `utils/mask.ts` | maskPhone/maskIdCard/maskEmail/maskName/maskBankCard/maskIp 纯函数 |
| 安全事件监控 | `views/SecurityAlertView.vue` + `GET /api/security-alerts` | 读 auth-kit 写的 `logs/security-alert.log`，按级别/类型筛选 + 统计，管理员可见 |

### RBAC 权限执行层（已落地，配了就生效）

| 能力 | 位置 | 说明 |
|---|---|---|
| 权限上下文接口 | `GET /api/me/permissions` | 返回当前用户 `isAdmin/menus/buttons/dataScope/department`，admin 全放行；非 admin 走 `employees.roleId → roles → 权限表` |
| 菜单权限 | `stores/user.ts` `canVisit()` + `router.ts` 守卫 + `DynamicSidebar` | 路由守卫按角色菜单权限过滤，侧边栏同步隐藏；`/profile` 等个人路由不受限，避免锁死 |
| 按钮权限 | `v-perm` 指令（`main.ts` 注册） | `<el-button v-perm="'system:menu:create'">`，无权限元素直接移除；按钮清单在 `PermissionManagementTab.vue` 的 `BUTTON_DEFS` |
| 接口级权限 | `routes/system.js` `requirePerm(key)` | 后端中间件工厂，admin 放行、非 admin 校验按钮权限；管理类接口本身有 `adminOnly` 兜底 |
| 菜单/权限管理 UI | `components/MenuManagementTab.vue` / `PermissionManagementTab.vue` | 菜单 CRUD + 角色勾选菜单权限 + 按钮权限（高危带二次密码），系统管理页两个 tab 已接入 |

> 权限数据来源：`roles` / `role_permissions` / `role_button_permissions` / `menus` 四张表，演示数据（10 个菜单 + 普通员工/部门经理的菜单权限）在 `db-extend-system.sql`。**表里的配置会真正影响可见页面和按钮**，不再只是摆设。

### 数据权限（行级 + 列级）

- **行级**：`roles.dataScope` = `all`（全部）/ `dept`（本部门）/ `self`（仅本人）。`GET /api/employees` 按当前用户角色的范围自动注入 `WHERE` 条件，非 admin 只能看到范围内数据。
- **列级**：非 `all` 范围时，手机号/身份证/邮箱/紧急联系人/地址自动脱敏（后端 `maskEmployeeRow`，策略与前端 `utils/mask.ts` 一致）。
- **改角色数据范围**：在角色管理编辑弹窗里切换，保存后会提升该角色下所有用户的 `token_version` 强制重新登录，确保权限立即刷新。

### 配置中心（多环境 + 版本回滚）

- **多环境**：配置带 `env`（dev/test/prod），接口 `?env=xxx` 过滤，页面顶栏切换；同一 configKey 在不同环境值互相隔离（联合唯一键 `configKey+env`）。
- **版本历史**：每次增删改自动写 `config_history` 快照，`version` 递增；`GET /api/configs/:key/history?env=xxx` 查历史。
- **一键回滚**：`POST /api/configs/:key/rollback`（body `{version, env}`）把配置恢复到指定版本，并生成新版本记录；页面「历史/回滚」弹窗可直接操作。
- **读时生效**：后端业务（如 IP 白名单开关）每次请求实时读表，改配置无需重启。

### 消息通知中心（全栈自带，可直接用）

- **后端**：`notifications`（通知）+ `notifications_reads`（广播按人已读）两张表在 `db-extend-system.sql`；接口 `GET /notifications`、`GET /notifications/unread-count`、`POST /notifications/:id/read`、`POST /notifications/read-all` 在 `routes/system.js`，受登录保护。
- **前端**：`composables/useNotification.ts`（单例状态 + 60s 未读轮询）+ `components/NotificationCenter.vue`（顶栏铃铛角标 + 下拉列表），挂在 `MainLayout` 顶栏。
- **产生通知**：后端调 `pushNotification(pool, { recipient, type, title, content, link })`。`recipient='*'` 为全员广播，否则指定用户名。骨架已在「创建用户/创建备份/恢复数据库/改密」处接入，照抄一行即可扩展。
- **广播已读隔离**：广播通知的已读写进 `notifications_reads`（按 username），一人已读不影响他人；定向通知直接更新 `isRead`。

## 公共组件清单（本次全量落地）

### 复用性 / 基础建设
| 组件 | 文件 | 说明 |
|---|---|---|
| 统一页头 | `components/PageHeaderBar.vue` | 品牌+首页+当前页+操作+回收站+返回，照搬 qy 成品，品牌走 config |
| 通用 CRUD 表格 | admin-ui `CrudPanel`（`/components` 演示） | 配置列+表单字段生成完整增删改查，已在数据字典页用起来 |
| 数据字典选择器 | `components/DictSelect.vue` | 传 category 自动加载字典项，支持 v-model / 数字值 |
| 富文本编辑器 | `components/RichTextEditor.vue` | Quill + DOMPurify 净化，防 XSS |
| 图片裁剪上传 | `components/ImageCropper.vue` | 原生 canvas 居中裁剪，零额外依赖，上传走 JWT |
| Excel 导入导出 | `utils/excel.ts` | 基于 xlsx：导出/模板/导入，支持表头映射 |

### 体验类
| 组件 | 文件 | 说明 |
|---|---|---|
| 主题切换 | `composables/useTheme.ts` + `themes.css` | 紫蓝/亮色/暗色三套，localStorage 持久化 |
| 布局设置抽屉 | `components/SettingsDrawer.vue` | 主题/多标签/紧凑模式/侧边栏折叠；入口在左侧菜单栏**底部 ⚙️ 设置**（全站常驻，不只首页顶栏有） |
| 多标签页导航 | `stores/tabs.ts` + `components/TabBar.vue` | 打开/关闭/关闭其他/右键菜单 + KeepAlive 缓存 |
| 返回顶部 | `components/BackToTop.vue` | 监听 `.content` 滚动，平滑回顶 |
| 骨架屏 | `components/PageSkeleton.vue` | 通用列表骨架，各页面可复用 |
| 引导页 | `views/OnboardingView.vue` | 首次登录 4 步特性引导，localStorage 记住 |
| AI 助手悬浮球 | `components/AiAssistant.vue` | 走后端 `/api/ai/chat`（配置 `LLM_API_URL`/`LLM_API_KEY` 即接真实模型）；后端不可用时回落本地规则并标注"演示回答" |

### 安全补强
| 组件 | 文件 | 说明 |
|---|---|---|
| TOTP 二次验证 | `components/TotpSetup.vue` + `common.js` | 纯 Node crypto 实现 RFC6238，二维码用 qrcode，无需 otplib |
| 会话管理 | `components/SecurityAdmin.vue` | 在线会话列表 + 踢下线（提 token_version 使旧 token 全失效） |
| IP 白名单 | `components/SecurityAdmin.vue` + `server.js` `/api/ip-check` | 支持 IP/CIDR，配置开关控制是否启用 |
| 审计导出 + 脱敏策略 | `utils/mask.ts` + `OperationLogView.vue` | 导出日志时按策略脱敏 IP/用户名 + 水印 |

### 运维类
| 组件 | 文件 | 说明 |
|---|---|---|
| 系统监控 | `views/MonitorView.vue` | CPU/内存/磁盘 echarts 图表 + 服务状态 + 15s 自动刷新 |
| 配置中心 | `views/ConfigView.vue` | key-value 配置增删改，改后立即影响后端逻辑 |
| 定时任务 | `views/TaskView.vue` | 任务注册表 + 启停开关（真实调度由 pm2 cron 兜底） |
| 接口文档 | `views/ApiDocsView.vue` | 零依赖接口清单，按模块分组 + 搜索 |
| 文件服务 | `views/FileServiceView.vue` | 统一上传/下载/预览/列表/删除，本地存储 + 对象存储适配位 |
| 消息通道 | `views/MessageChannelView.vue` | 站内信/邮件/短信/微信统一发送入口，未配外部资源走控制台适配器 |

### 底座能力：网关 / 全链路日志 / 文件与消息

**统一网关**（`server/middleware/gateway.js`，全局生效）
- CORS + JWT 前置鉴权 + 天气接口服务端转发
- 全局限流（默认 300 次/分）+ 写操作分级限流（60 次/分）+ 登录独立限流（15 分钟 10 次，第 11 次起 429）；`/health` 等探针接口白名单放行
- 可通过 `.env` 调：`RATE_MAX` / `RATE_WINDOW_MS` / `WRITE_RATE_MAX` / `LOGIN_RATE_MAX`

**全链路 Trace ID**
- 每个请求自动分配 `X-Request-Id`（支持上游透传），响应头回传；前端响应拦截器自动捕获
- 操作日志表新增 `traceId` / `requestBody` / `responseResult` / `durationMs` 四列（敏感字段自动打码）
- 操作日志页可按 Trace ID 检索，展开可见请求参数、响应结果、耗时；慢接口（>800ms，`SLOW_REQUEST_MS` 可调）自动写安全告警

**统一日志与自动轮转**（`server/services/logger.js`，零依赖 / Windows 与 Linux 同一套逻辑）
- **新增菜单无需再写轮转代码**：`console.log/info/warn/error` 在 `server.js` 最顶部被接管，自动落 `logs/app.log`；业务用 `createLogger('模块名')` 则写 `logs/模块名.log`。定时器扫描 **`logs/` 目录下所有 `.log`**（按目录不按文件白名单），按大小（`LOG_MAX_SIZE_MB`，默认 10MB）+ 天数（`LOG_RETENTION_DAYS`，默认 14 天）自动归档清理，保留 `LOG_MAX_FILES` 份（默认 5）。
- 输出 JSON Lines（`ts` / `level` / `traceId` / `pid` / `msg`），同请求链路日志自动带 Trace ID；终端仍按原样打印，`pm2 logs` / `docker logs` 可直接看。敏感字段（密码 / token / 身份证 / 手机号）自动打码。
- 配置：`.env` 中 `LOG_DIR` / `LOG_LEVEL` / `LOG_MAX_SIZE_MB` / `LOG_MAX_FILES` / `LOG_RETENTION_DAYS` / `LOG_JSON` / `LOG_CONSOLE_CAPTURE` / `LOG_ROTATE_INTERVAL_MS`（均有默认值）。
- 查看：`npm run logs:tail`（跨平台，Windows 无 `tail` 也能用，如 `node scripts/log-view.mjs tail app 100`）与 `npm run logs:verify`（轮转门禁）。
- **Filebeat → Elasticsearch → Kibana（可选，未内置）**：Filebeat 直接采集 `LOG_DIR/*.log`，JSON 解析后按 `level` / `traceId` / `msg` 建索引与 data view。底座只保证产出结构化日志，ES/Kibana 需按部署环境单独搭建，不在 starter 默认依赖里。
- 自动化：`npm run check:logs` / 前端「安全自检」新增「日志与轮转门禁」/ GitHub Actions 与 Jenkins 门禁均已接入，会检出绕过 `logs/` 目录直写日志的新代码。

**列表默认倒序（最新在顶部）**
- 所有数据记录列表（用户/角色/部门/定时任务/IP 白名单/工作流/表单/报表/租户/套餐/订阅/ETL/API Key/检测规则等）查询统一 `ORDER BY id DESC`（或 `createdAt DESC`），打开页面第一条就是最新。
- 业务排序保持正序并在门禁白名单登记理由：菜单/字典/基础数据按 `sort`、流程节点按执行顺序、按名称分组的筛选项。
- 新增列表查询若写裸 `ORDER BY id` 且未登记理由，`npm run check:list-order` / 前端「列表倒序门禁」/ CI 会直接阻断。

**UI 公共设置（九项一致性约定）**
- 所有约定收口在 `web/src/utils/ui-defaults.ts`，新增页面/菜单直接引用，不再各自硬编码：
  1. **分页大小**：`PAGE_SIZE=20`（档位 `PAGE_SIZES`），全局搜索取 100 / 首页取 1 属特例已在门禁白名单登记。
  2. **时间格式**：`formatDateTime()` → `YYYY-MM-DD HH:mm:ss`，`formatDateOnly()` → `YYYY-MM-DD`。
  3. **空态与错误文案**：`EMPTY_TEXT` / `LOADING_TEXT` / `ERROR_LOAD` / `CONFIRM_DELETE` 等常量。
  4. **状态枚举与颜色**：`statusTag(status)` 统一映射到 Element Plus tag type，中英文枚举均已覆盖。
  5. **ID 列与操作列**：`ID_COLUMN`（宽 80 居中）/ `ACTION_COLUMN`（宽 220 固定右侧），操作顺序查看→编辑→其他→删除。
  6. **数字与金额**：`formatAmount()`（¥ + 千分位 + 2 位小数）/ `formatNumber()` / `formatBytes()`。
  7. **表单校验时机**：输入框 `RULE_TRIGGER_INPUT=blur`、下拉/单选 `RULE_TRIGGER_SELECT=change`。
  8. **导出文件名**：`buildExportFilename(name)` 原样保留中文名 + 追加时间戳（如 `审计日志_20261201_163500.xlsx`），**不做去中文/ transliterate**。
  9. **后端响应码**：`middleware/response-shape.js` 一处挂载，所有 `{ success }` 响应自动补 `code`（成功 0 / 失败取 HTTP 码），统一 404 与错误处理。
- 自动化：`npm run check:ui-conventions` / 前端「安全自检」新增「UI 公共设置门禁」/ GitHub Actions 与 Jenkins 均已接入；新增代码若硬编码 pageSize、裸写 `toLocaleString`、状态色三元、手写导出时间戳，或漏挂响应码中间件，会被告警或阻断。
- 注意：第 8 项按用户约定保留中文文件名（早期方案曾提议转写为英文名，已废弃）。

**统一文件服务**（`server/routes/files.js`）
- 接口：`POST /files/upload`、`GET /files`、`GET /files/:key/preview`、`GET /files/:key/download`、`DELETE /files/:key`
- 扩展名白名单 + 20MB 大小限制（`FILE_MAX_SIZE` 可调）；元数据入 `file_objects` 表
- 底层存储由 `STORAGE_DRIVER` 决定（默认 `local`），预留 `minio`/`oss` 适配位——切换驱动不改任何业务接口

**统一消息通道**（`server/services/message-channels.js` + `server/routes/messages.js`）
- 一个 `sendMessage({ channel, to, title, content })` 覆盖 站内信/邮件/短信/微信
- 站内信已实现（写 notifications 表）；其余三通道：填了对应 `.env` 走真实服务，没填走**控制台适配器**（消息写入 `logs/message-center.log`，不丢）
- 启用真实通道只需在 `.env` 配：`SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS`、`SMS_API_URL/SMS_API_KEY/SMS_SIGN`、`WECHAT_WEBHOOK`，无需改代码
- 消息通道页可查看各通道就绪状态、发送测试消息、查发送日志

**统一认证与开放能力（新增）**
- **刷新令牌**：`POST /api/refresh`（公开）用 `refreshToken` 换新 access token，绑定 `tokenVersion` + 密码摘要，改密/踢下线后自动失效。密钥 `REFRESH_SECRET` 独立于 JWT，**生产必须配置否则拒绝启动**。登录响应 `data.refreshToken` 下发，前端 admin-ui 401 拦截器自动调用。
- **开放平台 API Key**：`middleware/api-key-auth.js` 支持 `X-API-Key + X-API-Secret`（HMAC + 时间戳防重放）与 Bearer 两种凭证，`requireScope('read')` 做范围校验。示例接口 `GET /api/open/ping`（在全局 JWT 鉴权之前，仅 API Key 可访问）。密钥生成仍在本页 `platform.js`，库里只存 `secretHash`。
- **SSE 短时效票据**：`POST /api/sse/ticket`（需登录）签发 60 秒一次性票据，`GET /api/sse/notifications?ticket=xxx` 消费后立即失效，避免长期 JWT 走 URL 进访问日志；原 `token=` 路径保留兼容。
- **进程状态后端**：`services/state-backend.js` 把登录锁定/限流/幂等状态收口为可插拔接口，默认内存（单实例等价旧行为）。多实例部署需注入 Redis 等适配器并设 `STATE_BACKEND=redis`，`npm run check:state-backend` 会显式标人工提醒。
- **多数据库迁移**：`scripts/migrate.mjs` 按 `DB_DRIVER` 分发 MySQL / PostgreSQL；PG 走 `pg` + `sql/dialect/postgres.sql`，缺依赖或方言 SQL 明确报错，不再静默用 MySQL 脚本跑 PG。
- **可观测告警**：`monitoring/alerts.yml`（基于真实 `gateway_*` / `process_*` 指标），`prometheus.yml` 已接 `rule_files` 与 Alertmanager 地址。Alertmanager / node_exporter 需单独部署，见 `monitoring/README.md`（环境项，人工确认）。

**新增能力批次二（快照 / 归因 / 归档 / 导出，11 项）**
- **操作快照回放**：`services/audit-snapshot.js` 在 DELETE / 回滚 / 密钥与权限变更等高危请求结束时自动落上下文快照（敏感字段递归打码），`/api/cap/snapshots` 列表、`/:id/replay` 回放某资源的操作链。表 `audit_snapshots` 已进迁移合集。
- **根因归因**：`POST /api/cap/root-cause` 聚合日志错误码、自检结果（前端把面板当前值传入）、配置变更与症状关键词，规则引擎给 `causes`（类型/置信度/证据/建议）；可选注入 LLM 适配器追加解读，失败自动忽略。AI 运维页新增「根因归因」与「趋势」两个标签。
- **审计日志冷热分层**：`services/audit-archive.js` 归档为 `audit-YYYYMM.json.gz` + `.manifest.json`（含 sha256），`dryRun` 默认 true、`purge` 默认 false，只有归档成功落盘才删主表。归档记录表 `audit_archive_runs`。
- **接口文档**：`ApiDocsView` 从静态清单改为读真实 `/api/api-docs.json`，可展 schema、看 bearerAuth 要求与 200/401 响应模型。
- **SQL 方言落地**：`services/dialect-ddl.js` 被 `migrate.mjs` PG 分支消费，MySQL DDL 转 PG DDL 后再执行，不再静默混跑；MySQL 幂等补列段转 TODO 注释待人工转写。
- **引导页配置化**：`OnboardingView` 从 `getConfigs('onboarding')` 读步骤，失败回退内置 4 步。
- **自检报告导出**：安全自检页支持 Markdown / HTML 报告下载、最近 10 次快照保存、与上次对比「新增问题/已修复」。
- **配置变更回滚**：`POST /api/cap/config-audit/rollback` 依据 `config_audit` 表把旧值写回 `runtime-config`，空旧值拒绝回滚，回滚本身也留痕；配置中心新增「变更审计与回滚」标签。
- **审计链看板**：`/audit-chain` 三标签——哈希链校验、操作快照回放、归档管理。
- **趋势面板**：AI 运维页每 10 秒采样缓存键数与熔断数（原生 SVG 折线，零依赖），保留最近 60 点。
- **异步导出中心**：`/export-center` 提交任务 → `POST /api/cap/exports`，任务落本地 JSON、结果写 CSV，worker 每 5 秒轮询，支持下载/取消/过期清理；`type` 与排序字段走白名单。
- 门禁：`npm run check:new-capabilities` 校验服务/路由/SQL/前端/菜单导览接线，PG 真机迁移与 Alertmanager 部署显式标人工。

> 更详细的逐步骤讲解、原理和常见坑，见 [../../docs/新项目接入指南.md](../../docs/新项目接入指南.md)。
