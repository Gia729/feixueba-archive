# 飞雪吧 精品帖 · 贴吧史料

百度贴吧「飞雪吧」精品区的非官方粉丝存档。保存 2006 年以来的精品帖楼层、文字与图片链接，按原帖顺序阅读。

- 在线访问：<https://gia729.github.io/feixueba-archive/>
- 视觉风格与 <https://github.com/Gia729/feixue-archive> 保持一致。
- 2,017 个精品帖 · 118,184 个楼层 · 63 条楼中楼 · 48 张已找回图片（本地副本）
- 非商业的粉丝保存用途；与百度贴吧及当事人无关。

## 本地运行

仓库是纯静态站点，但数据由页面通过 `fetch` 读取 `data/` 下的 JSON。受浏览器 CORS 策略限制，**直接双击 `index.html` 只会显示「存档读取失败」**。请在仓库根目录启动一个本地 HTTP 服务：

```bash
python -m http.server 8000
# 或
npx serve .
```

然后打开 <http://localhost:8000/>。

## 目录

```text
index.html                 精品帖列表（搜索 / 排序 / 分页）
thread.html?id=<tid>       帖子阅读页（楼层、楼中楼、搜索 / 只看楼主 / 日期 / 楼层跳转 / 分页）
assets/archive.css         与 feixue-archive 共用的样式
assets/extra.css           帖子列表与楼中楼的补充样式
assets/threads.js          列表页脚本
assets/reader.js           阅读页脚本
assets/archive-images/     已找回图片的本地副本（按 URL 哈希命名）
data/index.json            贴吧信息 + 全部帖子索引（thread 表）
data/threads/<tid>.json    每个帖子一个分片：posts（楼层）+ comments（楼中楼）
```

## 页面机制

- 列表页一次加载 `data/index.json`（约 620 KB），按 20 帖/页分页；支持按标题、作者、摘要搜索、「只看含图/链接」筛选（帖子内含图片或链接），以及「最近回复 / 回复最多 / 最新发帖」排序。
- 阅读页按需读取 `data/threads/<tid>.json`，每页 40 楼；支持正文/作者搜索、只看楼主、日期范围、含图片链接筛选、楼层跳转与数字分页。
- 已找回的图片保存在本地（`assets/archive-images/`），以缩略图显示、点击可看大图；未找回的图片显示「图片未找回 · 原链接」；不盗链原站或第三方图床。
- 站内贴吧链接：原帖里指向本存档内精品帖的链接（`post.baidu.com/f?kz=`、`tieba.baidu.com/p/`）已改写为站内 `thread.html?id=`；其余改写为 `https://tieba.baidu.com/p/<tid>`。
- 正文为纯文本（图片 URL 已抽出到 `images` 字段），贴吧表情转为 `[表情名]`，正文链接可点击。
- 楼中楼显示在所属楼层下方。
- 尚未找回的楼层不会伪造，页面按实际入库数量展示（列表页显示「N 楼已入库」）。

## 数据来源

数据由自建爬虫抓取百度贴吧「飞雪吧」精品区（全部 2,017 个精品帖的帖子列表、楼层、楼中楼），导出为静态 JSON；正文里的图片 URL 已逐一检测，能取回的原图下载到本地，失效的保留原链接。部分楼层是原帖本身已删除（无法找回）。

## 版权

原文与图片版权归原作者所有。请勿将存档内容用于商业用途或大规模转载；页面代码可作参考。
