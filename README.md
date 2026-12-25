# 家味 · 今天吃啥（家庭私有菜谱 & AI 拍桌识菜）

专为家庭自用打造的私有菜谱与随机配菜网站，**零第三方依赖、单容器 Docker 运行、API Key 严格仅存后端**，支持通过 GitHub Actions + Watchtower 在 **飞牛 NAS（fnOS）** 上自动热更新。

## 核心功能
- **按餐搭配随机**：支持「1荤1素1汤」「2荤1素」「自定义」模板，支持**避开最近 3/7/14 天吃过的菜**、只抽快手菜、按冰箱剩菜筛选，支持单道**锁定**与**换一道**。
- **一键今日买菜清单**：自动合并本桌所有菜品所需主料与调料，支持手机勾选划掉和一键复制发微信。
- **批量拍桌识菜 & 智能去重**：一次可上传多张餐桌照片（一图识别 3-4 道菜），自动读取照片拍摄日期，AI 分析菜名、分类、主料、调料，并与现有菜谱做**名称+同义词+别名去重对齐**，入库前可逐项手动编辑。
- **通用兼容 AI 视觉接口**：原生支持 **OpenAI 兼容协议**（智谱 GLM-4V-Flash 免费、阿里云百炼 Qwen-VL、硅基流动、OpenRouter、OpenAI、本地 Ollama/OneAPI）、**Google Gemini 原生协议** 与 **Anthropic Claude 原生协议**。
- **安全隐私保护**：
  - 全站家庭口令保护（Scrypt 加盐哈希 + HttpOnly 签名 Cookie + 防爆破限流）。
  - 所有 AI 请求由后端代理转发，API Key 绝不下发给前端浏览器。
  - 上传的餐桌照片仅在登录后可访问。

---

## 飞牛 NAS（fnOS）零源码部署 + 自动热更新（手机也能操作！）

**不需要下载或上传任何代码文件**：
1. 打开飞牛 **Docker → Compose → 新增项目**（项目名填 `home-menu`，随便选一个空文件夹如 `/vol1/1000/docker/home-menu`）。
2. 选择「创建 `docker-compose.yml`」，直接粘贴本仓库 [`docker-compose.fnos.yml`](./docker-compose.fnos.yml) 的全部内容，点击**创建并启动**。
3. 启动后访问：`http://你的飞牛IP:3080`。
4. 首次打开网页设置**家庭访问密码**，然后在「设置与安全」里选一家 AI 服务商填入 API Key，点「测试连通性」即可开始批量上传餐桌照片！
5. **后续自动热更新**：以后每次代码推送到本仓库 `main` 分支，GitHub Actions 会自动在 ~1 分钟内打包新版多架构镜像（`amd64` + `arm64`），飞牛上的 Watchtower 每 5 分钟自动检测并无缝更新重启（`./data` 数据卷里的菜谱和照片完全保留）。

## 家人安全远程访问（无需公网 IP / 无需买域名）
推荐在飞牛和家人的手机上安装 **Tailscale**：
1. 飞牛安装并登录 Tailscale。
2. 家人手机/电脑安装 Tailscale 并登录同一账号（或共享飞牛设备）。
3. 出门在外直接访问 `http://飞牛的TailscaleIP:3080`，添加到手机主屏幕即可像 App 一样使用。

## 私人 Linux 服务器本地构建部署
```bash
git clone https://github.com/fanfan654321/home-menu.git
cd home-menu
docker compose up -d --build
```
数据保存在 `./data` 目录（包含 `home-menu.db` 和 `uploads/` 照片目录），迁移或备份只需复制整个 `data` 文件夹。
