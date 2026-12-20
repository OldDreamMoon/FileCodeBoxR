# FileCodeBoxR

![Go](https://img.shields.io/badge/Go-1.27.5-00ADD8?logo=go&logoColor=white)
![Vue](https://img.shields.io/badge/Vue-3.5-4FC08D?logo=vue.js&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-purego%20%7C%20system%20%7C%20native-003B57?logo=sqlite&logoColor=white)
![Upstream Baseline](https://img.shields.io/badge/Upstream-v2.7.1-blue)
![License](https://img.shields.io/badge/License-LGPL--3.0-blue)

**FileCodeBoxR** 是轻量级“文件快递柜” [FileCodeBox](https://github.com/vastsa/FileCodeBox) 的 Go 语言重写版本（以个人自用为主），内嵌通过 Git Subtree 集成的 Vue 3 前端 [FileCodeBoxFronted](https://github.com/vastsa/FileCodeBoxFronted)。

项目基于上游 **`v2.7.1`** 完成接口契约对齐与逻辑校对，并移除了 Gin 及其关联依赖、OpenDAL 与 libffi 运行时依赖，采用纯标准库 `net/http` 路由层（`internal/api/httpx`）与单二进制内嵌前端交付。除原有取件码、过期机制、防爆破和管理后台外，还补充了上传会话恢复、多文件集合与流式 ZIP、精简寄件码、分享管理凭证、子路径部署及本地加密记录备份等能力。

> **维护与支持说明**：本项目目前以个人自用为主，**不保证持续维护**，也不保证及时响应 Issue/PR，且**不会实时跟进上游新功能更新**（仅按个人需要偶尔吸收）。如有定制或长期维护需求，建议直接 **Fork** 后自行修改。当前开发与验证重心均在 **`local`（本地存储）驱动**；`s3`、`webdav`、`onedrive` 虽保留代码实现，但**未经过严格测试**，生产使用前请自行充分验证。

---

## 目录

- [核心特性](#核心特性)
- [与上游基线的差异](#与上游基线的差异)
- [快速开始](#快速开始)
  - [二进制运行](#1-二进制运行)
  - [Docker 运行](#2-docker-运行)
  - [生产部署（Docker Compose / systemd）](#3-生产部署docker-compose--systemd)
  - [首次初始化（`/setup`）](#4-首次初始化setup)
- [命令行参数](#命令行参数)
- [配置说明](#配置说明)
  - [静态配置（`config.yaml`）](#静态配置configyaml)
  - [常用动态配置](#常用动态配置)
  - [运行环境变量](#运行环境变量)
- [存储后端与资源规划](#存储后端与资源规划)
- [子路径部署与反向代理](#子路径部署与反向代理)
- [从源码构建](#从源码构建)
  - [环境要求](#环境要求)
  - [构建命令](#构建命令)
  - [SQLite 路线与体积参考](#sqlite-路线与体积参考)
- [项目结构](#项目结构)
- [安全与运维提示](#安全与运维提示)
- [CI/CD、测试与上游同步](#cicd测试与上游同步)
- [致谢与许可](#致谢与许可)

---

## 核心特性

### 交付与架构
- **单二进制内嵌前端**：构建阶段通过 `webzip` 生成可重复的 `web/dist.zip`，由 Go `//go:embed` 嵌入服务端，运行时无需 Python、Node.js 或独立静态文件服务。
- **纯标准库 HTTP 层**：已完全移除 `gin` 及 20 余项间接依赖，统一由 `internal/api/httpx` 提供路由与中间件，构建检查会阻止重新引入 Gin 或 OpenDAL。
- **以 `local` 存储驱动为主**：默认使用并重点验证 `local`；虽保留独立的 `s3`（兼容 S3 协议）、`webdav`、`onedrive` 代码实现，但**未经过严格测试**。上传、下载及分片合并优先走流式处理以控制内存占用。
- **显式 SQLite 路线**：独立二进制默认采用纯 Go SQLite（`purego`、`CGO_ENABLED=0`），Docker 镜像默认采用 Alpine + 系统 `sqlite-libs`（`system`），也可显式选择内置 C 源码（`native`）或 `musl` 全静态链接。
- **中英文 2024 版前端**：仅保留 2024 版 Vue 3 前端，支持简体中文 / English 切换以及浅色 / 深色 / 跟随系统主题，不再保留 2023/2024 版本切换入口，详见 [web/ARCHITECTURE.md](web/ARCHITECTURE.md)。

### 分享与传输能力
- **基础分享与取件**：支持文本与文件分享、自定义或随机取件码、按时间/次数/永久过期策略及防爆破限流。
- **分片上传与预签名上传**：支持上传会话协议 v2、可配置的并发分片（默认并发 4）、断点恢复、取消、幂等确认、临时空间预算上限及 S3 预签名直传/代理上传。
- **多文件集合与流式 ZIP**：支持最多 50 个成员、默认总量上限 10 GiB 的集合上传；全部成员完成后原子发布，支持单文件领取或动态流式 ZIP 下载（动态 ZIP 不支持 Range）。
- **提前分享与管理凭证**：Local 分片上传支持提前分享等待链接；发送记录保存独立管理凭证，支持查询、撤回，以及在管理员开启后进行有限延期或调整领取次数。
- **公开说明与校验值**：支持幂等初始化与发布可见性控制、可信完整文件 SHA-256 展示，并与私有领取/传输事件分页隔离。
- **精简寄件码**：支持上传授权、限时限次、独立大小与文件类型限制、原子批量创建、明确停用/重置/归档，以及按备注和状态筛选。
- **本地记录与加密备份**：浏览器端支持本地发送/领取记录检索、主动备份与恢复，以及完整分享链接识别；口令加密备份使用 WebCrypto，需在 HTTPS 或 `localhost` 环境下使用。
- **后台管理与容量概览**：提供仪表盘、活动日志、文件与整套集合管理、配置热更新、视图预设、NAS 本地目录分享及基于同一快照的只读容量账本。

### 部署与安全
- **首次安装向导**：未初始化时拦截业务接口并引导至 `/setup`；管理员凭据与 JWT 签名密钥持久化至数据库（`jwt_secret` 留空时自动生成强随机密钥）。
- **子路径与分享域名**：同一套构建产物支持根路径 `/` 或任意单级/多级部署前缀（如 `/box/`），并支持通过动态配置 `site_url` 独立指定对外生成的分享链接 origin；运维探针始终固定在根路径 `/health`。
- **低资源友好**：提供非 root、只读根文件系统、受限 `systemd` / `cgroup v2` slice 的部署模板（参考配置：256 MiB 内存、swap 0、1 CPU、64 tasks、`GOMEMLIMIT=160MiB`）。
- **访问控制与日志卫生**：内置上传/错误/登录/领取/元数据等分级限流、可信代理网段（`trusted_proxies`）、UTF-8 安全截断以及敏感凭证不落访问日志的保护。

---

## 与上游基线的差异

| 维度 | 上游 `FileCodeBox v2.7.1` | FileCodeBoxR |
| --- | --- | --- |
| 后端运行时 | Python / FastAPI | Go 1.27.5 单二进制（纯标准库 `httpx`） |
| 前端交付 | 独立前端或静态资源 | `web/` Git Subtree，压缩嵌入二进制（仅 2024 版中英文 UI） |
| SQLite 驱动 | aiosqlite / Tortoise ORM | `purego`（默认二进制）/ `system`（默认 Docker）/ `native` |
| 存储引擎 | 含 OpenDAL 等 | `local`（重点验证）；保留未严格测试的 `s3` / `webdav` / `onedrive`（已移除 OpenDAL / libffi） |
| 扩展协议 | 基础分享与分片 | 上传/领取会话 v2、精简寄件码、分享管理与调整、集合与流式 ZIP、本地加密备份 |
| 子路径部署 | 常规根路径部署 | 内置 `base_path` 前缀支持、`<base>` 注入与独立 `site_url` |

> OpenDAL 驱动已归档并从活跃构建中移除；若仍有历史 OpenDAL 数据，请先使用归档前版本完成迁移后再切换至本版本。

---

## 快速开始

### 1. 二进制运行

获取或自行编译可执行文件（默认输出 `bin/filecodebox-linux-amd64`）后：

```bash
mkdir -p configs data
cp configs/config.example.yaml configs/config.yaml

# 查看版本
./filecodebox-linux-amd64 -v

# 启动服务（若配置文件不存在，会自动生成默认配置）
./filecodebox-linux-amd64 -c configs/config.yaml
```

服务默认监听 `0.0.0.0:12345`，首次启动请访问 `http://127.0.0.1:12345/setup` 完成初始化。

### 2. Docker 运行

本项目通过 [deploy/Dockerfile](deploy/Dockerfile) 提供多阶段构建（前端 Node 22 + `pnpm`，后端 Go 1.27.5 + Alpine 3.24）：

```bash
# 默认构建：Alpine + 系统 SQLite (SQLITE=system)
docker build --platform linux/amd64 -f deploy/Dockerfile -t filecodeboxr:local .

# 可选构建：纯 Go SQLite (SQLITE=purego)
docker build --platform linux/amd64 -f deploy/Dockerfile --build-arg SQLITE=purego -t filecodeboxr:purego .
```

启动容器（建议挂载持久化数据目录与配置目录）：

```bash
mkdir -p ./data ./configs
cp configs/config.example.yaml ./configs/config.yaml

docker run -d \
  --name filecodeboxr \
  --restart unless-stopped \
  -p 127.0.0.1:12345:12345 \
  -v "$(pwd)/data:/app/data" \
  -v "$(pwd)/configs:/app/configs:ro" \
  filecodeboxr:local
```

> 请勿将包含真实存储密钥的 `config.yaml` 放入 Docker 构建上下文中。

### 3. 生产部署（Docker Compose / systemd）

仓库提供了受限生产部署模板：

- **Docker Compose**：[deploy/compose.yaml](deploy/compose.yaml)（非 root、只读根文件系统、`cap_drop: ALL`、`no-new-privileges`、HTTP `/health` 健康检查、日志轮转）与 [deploy/systemd/filecodeboxr.slice](deploy/systemd/filecodeboxr.slice)。
- **直接二进制 + systemd**：[deploy/systemd/filecodeboxr-deploy.service](deploy/systemd/filecodeboxr-deploy.service) 与 [deploy/config.binary.example.yaml](deploy/config.binary.example.yaml)。

首次安装示例（Docker Compose，需宿主机启用 systemd 与 cgroup v2）：

```bash
sudo install -m 0644 deploy/systemd/filecodeboxr.slice /etc/systemd/system/filecodeboxr.slice
sudo systemctl daemon-reload
sudo systemctl enable --now filecodeboxr.slice

# 预先创建目录与 /etc/filecodeboxr/docker.env（参考 deploy/compose.yaml 中的变量）
docker compose --env-file /etc/filecodeboxr/docker.env -f deploy/compose.yaml up -d --no-build
```

建议将发布目录、静态配置（只读挂载）、业务数据目录（`/app/data`）与临时磁盘目录（`TMPDIR`）分开管理；升级或回退前先停写并完成 SQLite 数据库与对应上传目录的一致性备份。

### 4. 首次初始化（`/setup`）

当数据库尚未设置管理员密码（或仍为历史默认值）时，系统会拦截业务 API 并引导至 `/setup`（设置了 `base_path` 时为 `<base_path>/setup`）。

建议首次部署先监听回环地址 `127.0.0.1` 或通过 SSH 隧道完成管理员密码设置、存储引擎与域名配置，确认健康后再对外暴露或通过反向代理接入 HTTPS。

---

## 命令行参数

| 参数 | 默认值 | 说明 |
| --- | --- | --- |
| `-c <path>` | `configs/config.yaml` | 静态 YAML 配置文件路径；不存在时会自动生成默认配置 |
| `-v` | `false` | 打印版本信息（`FileCodeBox-Go (FileCodeBoxR) v1.0.0`，发布构建自动注入标签版本）并退出 |
| `-clean-now` | `false` | 单次执行过期文件、过期预签名会话与未完成上传清理后立即退出 |

---

## 配置说明

### 静态配置（`config.yaml`）

完整模板见 [configs/config.example.yaml](configs/config.example.yaml)：

```yaml
server:
  host: "0.0.0.0"
  port: 12345
  mode: "debug"          # debug | release（生产环境建议设为 release）
  base_path: "/"         # 例如 "/box/"；反代需保留前缀，/health 探针始终位于根路径

database:
  driver: "sqlite"       # 当前实现使用 SQLite
  dsn: "./data/filecodebox.db"

storage:
  # 生效的存储驱动由管理后台动态配置 file_storage 控制（local / s3 / webdav / onedrive）
  local:
    root_path: "./data/uploads"
    temp_path: "./data/temp"
    data_root: "./data"  # NAS 本地分享目录为 data_root/local

security:
  jwt_secret: ""         # 留空时首次启动自动生成随机密钥并持久化到数据库
  token_expire_hours: 72

logging:
  level: "info"          # debug | info | warn | error
  file_path: "./data/logs/app.log"
```

### 常用动态配置

以下配置保存在 SQLite 中，可通过后台“系统设置”动态调整（完整字段定义见 `internal/config/config.go`）：

| 配置键 | 默认值 | 说明 |
| --- | --- | --- |
| `file_storage` | `local` | 存储后端：`local` / `s3` / `webdav` / `onedrive` |
| `storage_limit` | `0` | 存储空间上限（字节，`0` 表示不限） |
| `site_url` | `""` | 对外生成的取件链接、二维码与 `wget` 使用的 origin（如 `https://files.example.com`） |
| `open_upload` | `1` | 是否开放匿名上传 |
| `upload_size` | `10485760` | 单文件上传大小上限（默认 10 MiB） |
| `allowed_file_types` | `["*"]` | 允许上传的文件类型 |
| `enable_chunk` / `chunk_parallelism` | `0` / `4` | 是否启用分片上传及默认并发数 |
| `chunk_expire_hours` / `chunk_temp_limit` | `24` / `1 GiB` | 未完成分片过期时间与暂存预算上限 |
| `share_adjustment_enabled` | `0` | 是否允许发送者通过管理凭证有限延期或调整次数 |
| `download_timeout_seconds` / `download_idle_seconds` | `7200` / `300` | 代理下载与 ZIP 的总期限（2h）和停滞阈值（5m） |
| `download_rate_bytes` | `0` | 全局下载带宽预算（字节/秒，`0` 表示不限速） |
| `collection_zip_concurrency` / `collection_max_bytes` | `2` / `10 GiB` | 流式 ZIP 并发数与集合总量上限 |
| `upload_minute` / `upload_count` | `1` / `10` | 上传限流窗口与次数上限 |
| `error_minute` / `error_count` | `1` / `10` | 取件错误限流窗口与次数上限 |
| `login_minute` / `login_count` | `15` / `5` | 后台登录限流窗口与次数上限 |
| `trusted_proxies` | `[]` | 可信反向代理 IP 或 CIDR 列表，用于解析真实来源 IP |

### 运行环境变量

应用自身业务配置全部通过 `config.yaml` 与数据库管理，不读取自定义应用环境变量。容器与 `systemd` 模板中使用的运行时环境变量如下：

- `GOMAXPROCS`：限制 Go 调度并发（模板默认 `1`）
- `GOMEMLIMIT`：软内存上限（模板默认 `160MiB`）
- `TMPDIR`：临时文件目录（模板默认 `/app/tmp` 或 `/var/cache/filecodeboxr`）
- `TZ`：时区（模板默认 `Asia/Shanghai`）

---

## 存储后端与资源规划

> **验证范围说明**：本项目重心在 `local` 驱动；`s3`、`webdav`、`onedrive` 仅保留现有实现代码，**未经过严格端到端测试**，用于生产环境前请自行验证上传、分片合并、下载、清理与限流等行为。

| 后端 | 上传与合并方式 | 额外磁盘/资源规划建议 |
| --- | --- | --- |
| `local`（重点验证） | 文件句柄读写，分片合并验证后提交 | 预留 `root_path` 与 `temp_path` 磁盘空间 |
| `s3`（未严格测试） | 64 KiB 复制缓冲，单分片暂存在 `TMPDIR`；支持预签名直传与代理模式 | 按并发上传预留 `TMPDIR` 空间（单片上限 64 MiB，流式上传最多 528 MiB 暂存） |
| `webdav`（未严格测试） | 分片依次读入有界合并流后 PUT 上传 | 不在 Go 堆内缓存整文件，远端需支持相应 HTTP 上传方式 |
| `onedrive`（未严格测试） | 先将完整文件写入本地临时目录取得总长度，再按 Graph 协议上传 | 每个并发上传需预留完整文件大小的临时磁盘空间 |

> `TMPDIR` 应指向磁盘文件系统而非过小的内存 `tmpfs`；同时应结合并发上传数与分片大小合理设置 `chunk_temp_limit`。当前管理界面提供 Local、S3、WebDAV 表单，OneDrive 由后端配置接口支持。

---

## 子路径部署与反向代理

在 `config.yaml` 中设置 `server.base_path: "/box/"`（`/box` 会自动规范化为 `/box/`）即可将安装向导、API、前端资源与下载链接挂载至 `/box/`；探针 `/health` 始终保持在根路径。

反向代理需**保留前缀**，且对于大文件代理下载与流式 ZIP 建议关闭缓冲并放宽超时：

```nginx
location /box/ {
    proxy_pass http://127.0.0.1:12345;  # 结尾不要加 "/"，以保留 /box/ 前缀
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_buffering off;
    proxy_read_timeout 2h;
    send_timeout 2h;
}

location = /box {
    return 308 /box/$is_args$args;
}
```

> 应用不信任客户端伪造的 `X-Forwarded-Prefix` 或任意 `Host` 来生成对外链接；如需自定义分享域名，请配置后台 `site_url`，并在 `trusted_proxies` 中填写可信代理网段。

---

## 从源码构建

### 环境要求

- **Go**：`1.27.5`（见 [go.mod](go.mod) 与 [.mise.toml](.mise.toml)）
- **Node.js & pnpm**：Node.js 22+，通过 Corepack 使用 `web/package.json` 固定的 `pnpm@10.34.10`
- **辅助工具**：Python 3、`patch`（[scripts/build_go.py](scripts/build_go.py) 会在 `bin/build-modules/` 下对模块副本应用并校验 [build/patches/gorm-hooks.patch](build/patches/gorm-hooks.patch)，不会修改系统缓存或根 `go.mod`）
- **可选（CGO 构建）**：`SQLITE=native` 需要 C 工具链；`SQLITE=system` 额外需要系统 `sqlite-dev`；`musl` 静态构建需要 `musl-gcc`

### 构建命令

```bash
# 构建前端并编译 Go 服务端（输出 bin/filecodebox-linux-amd64，旁附 .build.json）
make build

# 分别构建前端或后端
make build-web
make build-server

# 静态检查（go vet，统一通过构建策略入口执行）
make check-build

# 显式选择 SQLite 实现（需要对应 C 工具链 / 开发库）
make build-server SQLITE=native
make build-server SQLITE=system

# musl 全静态构建示例（需提供 musl-gcc 绝对路径）
python3 scripts/build_go.py --sqlite native --cc /absolute/path/to/musl-gcc \
  --extra-tags netgo,osusergo \
  --ldflags='-s -w -linkmode external -extldflags -static' \
  build -o bin/filecodebox-musl ./cmd/server

# 清理可再生的构建产物
make clean
```

前端本地开发与检查：

```bash
cd web
corepack pnpm install --frozen-lockfile
corepack pnpm dev     # 开发服务器（默认连接 http://localhost:12345）
corepack pnpm build   # 依次执行 check:architecture、type-check、vite build
corepack pnpm lint    # ESLint
```

### SQLite 路线与体积参考

以下为移除 Gin、迁移至纯标准库 `httpx` 后在 Linux amd64（Go 1.27.4、`GOAMD64=v1`，含全部 4 种存储驱动及完整内嵌 `web/dist.zip`）下的实测基线：

| 构建路线 | 默认场景 | 主程序大小 | gzip (`-9 -n`) | ELF 直接动态依赖 |
| --- | --- | ---: | ---: | --- |
| `purego`（`CGO=0`） | 独立二进制默认 | **15.809 MiB** | 6.812 MiB | 无 |
| `native / musl` 全静态 | 单文件静态分发候选 | **14.160 MiB** | 6.174 MiB | 无 |
| `system`（Alpine `sqlite-libs`） | Docker 镜像默认 | — | — | `libsqlite3.so.0`、`libc.so.6` |

> 升级 Go 或 `gorm` 等依赖后若触发补丁或链接器检查告警，请审查并更新 [build/patches/gorm-hooks.json](build/patches/gorm-hooks.json)，切勿绕过检查。

---

## 项目结构

```text
FileCodeBoxR/
├── .github/                    # GitHub Actions CI/CD 与 Issue/PR 模板
├── build/patches/              # 构建时应用的 GORM 钩子字面量补丁与校验清单
├── cmd/server/                 # 程序入口 (main.go) 与链接器体积检查 (linker_check.go)
├── configs/                    # 静态配置模板 (config.example.yaml)
├── deploy/                     # Dockerfile、compose.yaml、二进制配置模板与 systemd 单元
├── internal/
│   ├── api/
│   │   ├── httpx/              # 纯标准库 net/http 路由与上下文（替代 Gin）
│   │   ├── router/             # 路由注册、安装向导拦截与前端嵌入静态托管
│   │   ├── handler/            # HTTP 处理器 (admin/chunk/common/delivery/presign/share/upload)
│   │   ├── middleware/         # 访问日志、异常恢复、鉴权、限流与上传约束
│   │   ├── download/           # 下载传输、Range 与观察器
│   │   └── urls/               # 部署前缀与分享链接拼装
│   ├── config/                 # 静态与动态配置、子路径规范化、策略校验
│   ├── model/                  # 数据库实体定义
│   ├── repository/             # 数据访问层、数据库初始化与迁移
│   ├── service/                # 核心业务逻辑（分享、分片、预签名、集合、寄件码、管理）
│   ├── sqlitedb/               # SQLite 驱动选择（purego / native / system）与连接初始化
│   ├── storage/                # 存储驱动抽象与实现 (backend/local/s3/webdav/onedrive)
│   ├── task/                   # 定时清理与维护任务
│   └── transfer/               # 流式传输与带宽限速辅助
├── pkg/                        # 公共工具包 (codegen/hash/response/token/validator)
├── scripts/                    # 统一构建 (build_go.py / build_support.py) 与上游同步脚本
├── web/                        # Vue 3 + Vite + Tailwind 前端（Git Subtree）
├── LICENSE                     # GNU LGPL-3.0
├── Makefile                    # 构建、静态检查、清理与上游同步任务
└── go.mod
```

---

## 安全与运维提示

1. **先初始化再开放公网**：部署完成后务必第一时间通过受控网络访问 `/setup` 设置强管理员密码。
2. **HTTPS 与本地记录加密备份**：浏览器口令加密备份/恢复依赖 WebCrypto 安全上下文，需在 HTTPS 或 `localhost` 下使用；普通公网 HTTP 不支持静默降级保护。
3. **反向代理超时与缓冲**：下载限速与大文件/流式 ZIP 依赖 `proxy_buffering off` 及足够的 `proxy_read_timeout` / `send_timeout`（建议与 `download_timeout_seconds` 对齐）。
4. **一致备份与迁移**：升级或回退前请同时备份 SQLite 数据库及对应的上传/分片目录，避免仅回退二进制而忽略数据库 schema 差异。
5. **敏感信息隔离**：运行配置、数据库、日志、本地工具链及凭据应保存在版本控制与构建上下文之外（`.gitignore` 已忽略 `.local/`、`configs/config.yaml`、`*.db`、`bin/`）。

---

## CI/CD、测试与上游同步

- **GitHub Actions CI**（[.github/workflows/ci.yml](.github/workflows/ci.yml)）：推送或提交 PR 时自动执行前端架构检查、类型检查、生产构建与 Node 单元测试，Go `vet`、单元测试（含 `web/embed_test.go`）及 `purego` / `system` 构建校验，以及 `deploy/Dockerfile` 镜像构建验证。
- **自动发版**（[.github/workflows/release.yml](.github/workflows/release.yml)）：推送 `v*` 标签或手动触发时自动向前后端与 Docker 镜像注入标签版本号，构建 Linux `amd64` / `arm64` `purego` 二进制压缩包与 SHA-256 校验清单发布 GitHub Release，并将 Linux `amd64` 镜像推送至 GHCR（`ghcr.io/<owner>/<repo>`）。
- **本地单元测试**：

```bash
# 前端测试（需先完成 web/ 依赖安装）
node web/scripts/build-regression.mjs /tmp/frontend.test.cjs && node --test /tmp/frontend.test.cjs

# Go 单元测试（先运行 make build 以生成 web/dist 和 web/dist.zip）
CGO_ENABLED=0 go test -mod=readonly -tags=sizecheck,nomsgpack,validator_novalidatefn,webzip ./...
```

- **上游参考（供 Fork 按需使用）**：本项目不会实时跟进上游功能更新；前端通过 Git Subtree 集成在 `web/`，如自行 Fork 后希望跟踪或比对上游 `v2.7.1` 之后的变更，可参考以下命令：

```bash
make upstream-check      # 检查前后端上游新版本与提交
make upstream-sync-fe    # 通过 Git Subtree 拉取并合并前端上游更新
make upstream-log-be     # 查看后端上游在 v2.7.1 之后的提交
make upstream-diff-be    # 查看后端上游在 v2.7.1 之后的变更统计
```

---

## 致谢与许可

- 后端原型与协议基线：[vastsa/FileCodeBox](https://github.com/vastsa/FileCodeBox)
- Vue 3 前端项目：[vastsa/FileCodeBoxFronted](https://github.com/vastsa/FileCodeBoxFronted)

本项目沿用上游协议，采用 [GNU Lesser General Public License v3.0](LICENSE) 发布。本项目与上游项目无官方从属关系；使用、修改及再分发时请遵守 [LICENSE](LICENSE) 及相关依赖的开源协议要求。
