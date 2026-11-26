# Tesla Journal · 车辆数据舱

自托管的 Tesla 车辆数据看板。支持中英文切换、移动端浏览、车辆总览、行程回放、充电与采样记录、告警、原始数据查询和 CSV 导出。AI 助手通过 OpenRouter 生成车辆摘要和单次行程分析。

`compose.independent.yaml` 用于独立部署。`collector.py` 连接中国区 Tesla Fleet API，`telemetry.py` 从 MQTT 接收遥测记录，`app.py` 提供网页和数据接口，`assistant.py` 提供 AI 接口。数据存于 PostgreSQL。`compose.yaml` 保留早期连接现有 TeslaMate 数据库的方式。

## 部署与接手

1. 将 `.env.example` 复制为本地 `.env.independent`，填入数据库、看板、Tesla、MQTT 和 OpenRouter 配置。看板用户名为 `admin`。OpenRouter 默认模型为 `openrouter/free`。`TOKEN_KEY` 可用 `cryptography.fernet.Fernet.generate_key()` 生成。
2. 续用部署时，保留数据库和采集状态卷。首次从 TeslaMate 迁移时，先启动 `journal-db`，再在能访问源库和目标库的环境中运行 `migrate.py`。脚本负责建表、复制记录和创建只读看板账号，连接信息与 `reader_password` 通过 stdin 提供。
3. 使用遥测时，在本地生成 `mosquitto/passwd`，并配好车端接收链路。使用 FRP 时，提供本地 `frp/` 构建目录和认证配置。按需要启动已经配置好的服务。
4. 在部署目录运行 `docker compose --env-file .env.independent -f compose.independent.yaml ps` 查看服务。看板默认绑定 `127.0.0.1:3080`，已有内网部署可通过 `JOURNAL_BIND_ADDRESS` 指定原地址。

修改 `static/app.js`、`static/index.html` 或 `translations.en.json` 后，运行 `python build_en.py` 重新生成英文界面。网页使用内置 2D 车辆图。旧 3D 查看器所用的 `static/model3-black.glb` 是可选本地资源，使用时自行提供有权使用的模型文件。

照片来源与许可见 [IMAGE-CREDITS.md](IMAGE-CREDITS.md)。第三方前端依赖的许可证见 [licenses](licenses)。
