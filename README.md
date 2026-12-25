# 涂库 · 网页版（TUKU Web）

> 画师的在线参考图管理库

> **这是一个 vibecoding 项目**：功能设计由作者完成，代码部分由 AI 完成与迭代。

[项目地址](https://github.com/Sy10325bx/TUKU) · 开发者：白虾 · [Bilibili](https://space.bilibili.com/3461581268585148)

> 当前应用版本：0.2.0

涂库是一个**为画师设计的**、**本地优先、纯静态**的参考图库，采用标签式分类检索，完全运行在浏览器中。导入图片、打标签、写描述、分类整理，再用标签或语义找到它们。图片、标签、描述等所有数据都保存在本地，不会有任何上传操作。

[进入涂库](https://sy10325bx.github.io/TUKU/)

如果这个工具对你有帮助，欢迎 Star 支持。

## 主要功能

- **图库**：批量导入图片并生成缩略图；支持标题、标签、描述、面部朝向、分类和星标。
- **浏览**：大图、小图、详情三种视图；电脑端详情可缩放和拖动，手机端适配触屏。
- **整理**：分类树、标签筛选、标签管理，以及批量加标签和批量删除。
- **找图**：标签筛选 + 可选本地语义搜索；电脑端点击顶部搜索框，在下方打开面板，结果直接显示在主图库。
- **参考画布**：从主页顶栏「画布」、图片卡片星标下的「＋」或详情页「加入参考画布」打开；支持多画布、拖拽/缩放/旋转、裁剪、复制、层级调整、自动保存和快捷键撤销重做。
- **画布包**：参考画布支持完整包 / 轻量包 `.tkz` 的导出和导入。
- **备份**：图库支持 ZIP 导出/导入，重名项目可跳过、保留（加尾标）或覆盖；参考画布另用 `.tkz` 单独导出/导入。
- **离线与适配**：首次打开后通过 Service Worker 缓存，可离线打开；手机端为抽屉标签栏、两列大图。

## 参考画布

从主页顶栏的「画布」、图片卡片星标下的「＋」，或详情页的「加入参考画布」都可以打开参考画布。它是独立页面，和主图库一样保存在当前浏览器，支持多画布、拖拽/缩放/旋转、裁剪、复制、层级调整、删除和自动保存。

- 撤销：`Ctrl/Cmd+Z`；重做：`Ctrl/Cmd+Shift+Z` 或 `Ctrl/Cmd+Y`。
- 右上角「…」可以导入/导出当前画布为 `.tkz`。完整包包含图库原图、临时图片，以及图库图片的标签、描述、收藏；轻量包只包含临时图片。
- 画布布局、画布列表和临时图片不包含在图库 ZIP 备份中；清理浏览器数据前请分别导出备份。
- 参考画布暂不支持多标签页实时同步，建议一次只开一个画布标签页。

## 语义增强

默认关闭，首次启动会询问是否启用；也可以在「设置 → 语义」中启用、停用或清除缓存。

- 首次启用需要下载约 **40MB**：`bge-small-zh-v1.5` 量化模型约 24MB + ONNX Runtime CPU/WASM 约 15MB；未启用不会下载。
- 在浏览器本地 Web Worker 中计算，不会把图片、标签或描述上传到外部服务。
- 语义匹配只用于**文字**：标签名称和图片描述；不会生成图片、修改图片，也不会使用你的图库训练模型。
- 采用非生成式文本嵌入模型：对每个标签和描述分块计算向量，取余弦相似度；低于 0.35 不作为语义命中。
- 排序权重默认折叠在「高级选项」中，默认标签 50% / 语义 50%。

## 快速开始

### 在线使用

[进入涂库](https://sy10325bx.github.io/TUKU/)

### 本地部署

不能直接双击 `index.html` 使用（浏览器会限制本地 WASM、IndexedDB 和 Service Worker），需要通过 HTTP(S) 访问。

```bash
git clone https://github.com/Sy10325bx/TUKU.git
cd TUKU
# 如果你的 index.html 在下一级子目录中，请先进入该目录
python3 -m http.server 8765
```

然后打开 <http://127.0.0.1:8765/>。

## 部署

把包含 `index.html` 的整个目录原样上传到任意静态托管即可：GitHub Pages、Cloudflare Pages、Vercel，或自己的 Nginx / 静态服务器。

要求 HTTPS（或 localhost）。项目**不需要后端、不需要构建、不需要 npm install**；请保留 `js/`、`css/`、`icons/`、`vendor/`、`models/`，模型和语义运行时会按需加载。

## 数据与备份

- 原图、缩略图、SQLite 数据库和设置都保存在当前浏览器中。
- 清理浏览器站点数据或更换浏览器会丢失图库，请在「设置 → 数据」导出备份。
- 参考画布的布局、画布列表和临时图片不保存在图库 ZIP 备份里，请使用画布右上角「…」单独导出 `.tkz`。
- 首次打开会显示数据保存提醒；勾选「不再提示」后不再显示。
- 支持导出/导入 ZIP 备份；重名项目可选择跳过、保留（加尾标）或覆盖。
- 浏览器站点数据被清空后，语义模型缓存也会被删掉；重新启用时按提示重新下载即可。

## 项目结构

```text
.
├── index.html
├── canvas.html                 参考画布页面
├── LICENSE
├── THIRD_PARTY_NOTICES.md
├── licenses/                   第三方许可证与声明原文
├── css/
│   ├── styles.css
│   └── canvas.css
├── icons/                      网站图标（favicon、Apple Touch、192/512）
├── vendor/                     SQLite WASM、fflate ZIP 库、Konva 画布库
├── js/
│   ├── storage.js              数据层：SQLite、IndexedDB、标签/搜索、缩略图、配置
│   ├── theme.js                主题与系统主题监听
│   ├── widgets.js              公共组件：弹层、提示、侧栏、图片流
│   ├── semantic.js             语义模型缓存、下载、启动检测和 Worker 管理
│   ├── semantic_search.js      标签/描述混合搜索与向量缓存
│   ├── userdata.js             用户数据 ZIP 导入导出
│   ├── canvas_link.js          主页与参考画布连接（标签页/待加入队列）
│   ├── app.js                  主入口、启动、事件绑定
│   ├── workers/semantic.worker.js  BGE 向量计算 Worker
│   └── pages/
│       ├── gallery.js          主图库、视图切换
│       ├── image_manage.js     批量管理
│       ├── detail.js           详情页
│       ├── edit.js             编辑信息
│       ├── import.js           导入文件
│       ├── search.js           找图（手机弹窗 / 电脑锚定面板）
│       ├── canvas.js           参考画布：交互、裁剪、撤销、.tkz 导入导出
│       ├── settings.js         设置
│       └── tag_manage.js       标签管理
├── sw.js                       离线缓存
├── vendor/semantic/            ONNX Runtime CPU/WASM 与轻量分词器（按需加载）
└── models/bge-small-zh-v1.5/   语义模型（按需下载）
```

## 已知限制

- 数据占用受浏览器站点存储配额限制；请定期备份。
- 手机上较老版本的 Safari 对 IndexedDB / WebP 支持可能不完整，推荐使用 Chrome / Edge。
- 导入/导出大备份时受浏览器内存限制，建议在电脑端操作大图库。
- 语义增强首次启用合计下载约 40MB；手机端首次建立标签/描述向量可能较慢，之后使用缓存。
- 清除浏览器站点数据会同时删除模型、语义向量和图库数据，清除前请先在「设置 → 数据」导出备份。
- 语义增强首次启用需要联网下载模型；运行时不访问 Hugging Face。
- 参考画布暂不支持多标签页实时同步，建议一次只开一个画布标签页。
- 参考画布轻量包不包含图库原图；换设备或图库里没有同名图片时会缺图。

## License

本项目的代码与文档采用 [MIT License](LICENSE)。

第三方依赖和模型不在本项目 MIT 许可证覆盖范围内，仍遵循各自原有许可证。完整清单、许可证原文和分发注意事项见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

## 反馈与参与

- 项目地址：<https://github.com/Sy10325bx/TUKU>
- 问题反馈 / 功能建议：欢迎提交 [Issue](https://github.com/Sy10325bx/TUKU/issues)
- 开发者：白虾 · [Bilibili](https://space.bilibili.com/3461581268585148)

## 第三方与致谢

感谢以下开源项目与模型：

- [SQLite](https://www.sqlite.org/) / [sql.js](https://github.com/sql-js/sql.js)
- [fflate](https://github.com/101arrowz/fflate)
- [Konva](https://konvajs.org/)
- [ONNX Runtime](https://onnxruntime.ai/)
- [Hugging Face Tokenizers](https://github.com/huggingface/tokenizers)
- [BAAI BGE-small-zh-v1.5](https://huggingface.co/BAAI/bge-small-zh-v1.5) / [Xenova 转换版](https://huggingface.co/Xenova/bge-small-zh-v1.5)

完整第三方清单和许可证原文见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
