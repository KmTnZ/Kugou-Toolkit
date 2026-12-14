# Kugou Music · Web Client

一个以浏览器为运行环境的酷狗音乐客户端项目。目标不只是解析歌单链接，而是逐步具备音乐发现、搜索、播放、队列、歌单管理、下载与个人音乐资料整理能力。

线上入口：<https://kmtnz.github.io/Kugou-Toolkit/>

## 当前功能

### 音乐客户端框架
- Discover 首页与统一导航。
- 固定播放栏：播放/暂停、上一首/下一首、随机播放、循环模式、进度、音量和播放队列。
- 路由切换时保留当前播放器实例，不会因为进入搜索或媒体库而重置播放。
- 桌面与手机屏幕自适应布局。

### 本地音乐
- 从设备选择 MP3、M4A、AAC、FLAC、WAV、OGG、OPUS、AIFF、APE、WMA 等音频文件。
- 文件与元数据保存在当前浏览器的 IndexedDB 中，不会上传到本项目服务器。
- 根据常见的 `Artist - Title.ext` 文件名格式识别歌曲名与艺人。
- 支持单首播放、整库播放、整库加入队列、队列排序播放、移除与清空。

清除浏览器网站数据会影响本地曲库。大型音频库还受到浏览器可用存储空间限制。

### 在线目录与播放
- 目录搜索支持歌曲、艺人和专辑。
- 未配置后端时，保留现有浏览器直连接口与备用线路。
- 可在 Settings 中配置可信的自托管酷狗 API 服务。
- 配置服务后，搜索可以通过服务端转发；歌曲详情提供“立即播放”和“加入队列”，播放 URL 由服务端解析后交给浏览器播放器。

**在线流媒体播放需要一个兼容的自托管 API 服务。** 静态 GitHub Pages 不会执行酷狗 Android 请求签名，也不会保存或硬编码用户账号凭证。当前适配器覆盖 `GET /search`、`GET /search/hot` 和 `GET /song/url` 这组核心路由；服务端应启用正确的 CORS 设置。请只连接自己部署或明确信任的服务。

推荐参考 <https://github.com/MakcRe/KuGouMusicApi>。其服务默认端口为 3000；启动方式、环境变量和部署步骤以该仓库 README 为准。连接时在本项目 Settings 中填写 API 服务根地址，例如 `http://127.0.0.1:3000`（仅本机回环地址允许 HTTP）或你的 HTTPS 服务地址。

<https://github.com/Linsxyx/KugouMusic.NET> 也提供了搜索与播放 URL API。该项目当前 `Program.cs` 中的 CORS 中间件调用处于注释状态；从 GitHub Pages 跨域调用前，需要按其部署环境启用 CORS 或配置同源反向代理。

### 歌单与音乐资料
- 导入支持的酷狗歌单数据和 JSON 歌单。
- 本地创建、重命名、整理歌单，并把搜索结果加入歌单。
- 查看歌曲信息、歌词与可用标签/发行资料。
- 分析歌单交集、独有曲目、相似度、风格和创作者关系。
- 支持数据导出与回收站恢复。

### 下载
- 下载功能通过独立的 Termux MGD Local Bridge 工作。
- Web 客户端连接本机桥接服务，使用用户现有的酷狗登录状态执行下载。
- 下载与网页播放器是两条独立流程；本地桥接器当前不是在线流媒体代理。

## 架构

```
src/
  core/        播放器、队列、IndexedDB 曲库、设置和本地媒体库
  domain/      歌曲、歌单等领域模型
  providers/   酷狗目录、自托管 API、歌词、音乐资料和本地下载桥接
  ui/          首页、搜索、媒体库、歌曲详情和播放栏
  analysis/    歌单、风格与创作者关系分析
  importers/   歌单导入
  exporters/   歌单与分析结果导出
```

在线 API 适配边界与已知限制详见 [docs/CLIENT-ARCHITECTURE.md](docs/CLIENT-ARCHITECTURE.md)。

## 开发与部署

项目是原生 JavaScript ES modules，无运行时 npm 依赖。测试使用 Node 内置测试运行器：

```bash
node --test
```

GitHub Actions 会在 Pages 部署前运行测试，再使用 esbuild 打包前端资源并发布到 GitHub Pages。

## 参考项目

本项目借鉴这些项目的产品能力、API 路由设计与模块边界；没有直接复制 EchoMusic 的 GPL-3.0 源码。

- [MakcRe/KuGouMusicApi](https://github.com/MakcRe/KuGouMusicApi) — 酷狗 API 服务，MIT。
- [hoowhoami/EchoMusic](https://github.com/hoowhoami/EchoMusic) — 桌面音乐播放器，GPL-3.0；参考播放器、队列、歌词与媒体库等产品设计。
- [Linsxyx/KugouMusic.NET](https://github.com/Linsxyx/KugouMusic.NET) — .NET 酷狗服务层与客户端，MIT。

## 当前边界

本项目仍在迭代中。当前已有可用的本地音频播放与基础客户端框架；在线酷狗播放需要用户提供兼容 API 服务。账号登录与云端个人资料、官方推荐/排行榜/评论、在线歌单完整浏览等能力还没有全部接入。不会把尚未连接的服务伪装成已实现功能。

分享链接的深度解析链仍单独搁置，不属于本轮客户端框架改造范围。
