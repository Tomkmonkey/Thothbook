# 听书怪

把 EPUB 丢进去，直接开始听的网页听书器。Vue 3 + Vite，纯前端，书不上传服务器。

## 特性

- **一键听书**：拖入 EPUB 立即解析、自动开播，书架点封面即从上次的句子续听
- **智能切片**：`Intl.Segmenter` 断句 + 合并短句 + 长句在逗号处软切（默认 ≤96 字），既保证朗读连贯，也让高亮跟着句子走
- **提前缓存**：当前段优先合成，其后 N 段静默预取（默认 6 段），切片之间几乎无停顿；也可在目录里「预缓存本章」
- **双引擎**：Google 免费 `translate_tts`（免 Key）与 Google Cloud TTS（Wavenet / Neural2 音色，需 API Key）
- **Docker 一键部署**：页面与 TTS 服务端代理在同一个镜像里，浏览器全程只访问同源地址，国内也能听
- **纯白高斯模糊主题**：白色底 + 极淡色雾 + `backdrop-filter` 玻璃层，无暗色面板
- **断点续听**：句子级进度存 IndexedDB，关掉网页再回来直接继续
- **本地缓存管理**：音频按句子存进 Cache Storage，由 Service Worker 以稳定 URL 供给，`<audio>` 直接命中、原生管线负责缓冲与 Range；LRU 淘汰，可设上限（默认 150 MB）
- 键盘：`空格` 播放/暂停，`←` `→` 上一句/下一句，`Esc` 关面板

## 快速开始

```bash
npm install
npm run dev      # http://127.0.0.1:5178
```

导入 `sample/雾散之后.epub` 可以先体验（示例书由 `npm run sample` 生成）。

生产构建（本机运行，服务端同样代发 TTS）：

```bash
npm run build
npm start            # http://127.0.0.1:3000
npm run preview      # 预览版只有 Vite 的 /tts-proxy
```

## Docker 部署（推荐）

页面和 TTS 代理打进同一个镜像，浏览器只访问你的域名，**Google 请求全部由服务器发出**，所以国内打不开 Google 也不影响使用。

```bash
docker compose up -d --build
# 打开 http://服务器IP:8201
```

服务器本身能直连 Google 时无需改配置。若服务器在国内、出不了网，给容器配置一个可访问 Google 的出网代理，编辑 `docker-compose.yml`：

```yaml
environment:
  HTTPS_PROXY: http://user:pass@proxy.example.com:7890
```

不用 Compose 也可以：

```bash
docker build -t tingshu-guai .
docker run -d -p 8201:3000 --name tingshu-guai tingshu-guai
```

可用环境变量：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3000` | 容器内监听端口 |
| `HOST` | `0.0.0.0` | 监听地址 |
| `HTTPS_PROXY` | 空 | 服务端出网代理，支持账号密码 |
| `RATE_LIMIT` | `120` | 每 IP 每分钟请求上限，`0` 关闭 |
| `ALLOW_ORIGIN` | `*` | CORS 来源 |

## 关于 Google TTS 与跨域

**免费接口**（`translate.googleapis.com/translate_tts`）不返回 `Access-Control-Allow-Origin`，浏览器会按 ORB 拦截跨域响应——既不能 fetch 缓存，也不能直接塞给 `<audio>`，所以必须走服务端。Cloud TTS 虽然带 CORS，但国内浏览器同样连不上 Google，Docker 部署下也走服务端转发。

| 场景 | 免费接口 | Cloud TTS |
| --- | --- | --- |
| Docker / `npm start` | `/tts-proxy` 服务端转发，可缓存可预取 | `/cloud-tts` 服务端转发 |
| `npm run dev` / `preview` | Vite 内置 `/tts-proxy` | 浏览器直连（带 CORS） |
| 纯静态托管 | 需另配反代或在设置里填代理地址 | 浏览器直连 |

自建独立代理（只转发免费接口，零依赖）：

```bash
npm run proxy                       # http://127.0.0.1:8787/tts-proxy
# 然后在「听书设置 → 代理地址」填 http://127.0.0.1:8787
```

反向代理（Nginx）示例：

```nginx
location /tts-proxy {
  proxy_pass https://translate.googleapis.com/translate_tts?ie=UTF-8&client=gtx;
  proxy_set_header Referer "https://translate.google.com/";
  proxy_set_header User-Agent "Mozilla/5.0";
  add_header Access-Control-Allow-Origin *;
}
```

**Cloud TTS** 需在 Google Cloud 项目启用 *Cloud Text-to-Speech API*，在设置里填 API Key。语速在合成时生效，改动后会重新生成音频；Docker 下 Key 只发给自己的服务器再由服务器转发，不会直接暴露给 Google 之外的第三方。

## 目录

```
src/
  lib/
    epub.js      EPUB 解包、OPF/spine 解析、段落抽取、封面与目录
    segment.js   断句、切片、语言识别
    tts.js       双引擎合成、并发调度、缓存读写、LRU
    audiocache.js Cache Storage 音频缓存、LRU 索引、SW 接管检测
    player.js    双 Audio 预挂载播放、MediaSession、跳句、进度
    db.js        IndexedDB 封装（library / books / audio / kv）
  store/index.js 书架、设置、导入流程
  components/    书架、阅读器、播放条、目录、设置、Toast、图标
  styles/base.css 设计令牌与玻璃基类
public/
  sw.js         Service Worker：把 /__tts/<key> 映射到 Cache Storage，支持 Range
server/
  index.mjs     生产服务器：静态托管 + 免费/Cloud TTS 服务端转发
  proxy.mjs     独立免费接口代理（npm run proxy）
Dockerfile        多阶段构建，运行时镜像不含 node_modules
docker-compose.yml 端口、出网代理与限流配置
```

## 设计

- 画布：`#fff` + 三团极淡色雾（蓝/粉/绿，`blur(92px)`）+ 3% 噪点，避免大面积纯白“发死”
- 玻璃：`linear-gradient(145deg, rgba(255,255,255,.88), rgba(255,255,255,.6))` + `blur(34px) saturate(180%)` + 1px 高光描边 + 双层柔和投影
- 正文：思源宋体 / Songti，字号可调（16–26），行高 2.06，两端对齐
- 高亮：接近整行的淡蓝马克笔色块，`box-decoration-break: clone`，多行连续
- 强调色只有一支蓝（`#2f63f5`），其余全靠灰阶与留白

## 已知限制

- 仅支持 EPUB 2/3 的文字书；漫画、固定版式（FXL）、DRM 加密书籍不支持
- 免费接口单次请求约 200 字符上限，切片已控制在 96 字以内；高频预取可能被限流
- 清理浏览器数据会连同书与缓存一起清空
