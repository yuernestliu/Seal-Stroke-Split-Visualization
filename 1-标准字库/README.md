# 第一批标准字库

第一批按现有 500 字候选表顺序分配整数 ID 1–500。目录名、`字形.json` 中的 `id` 和新单字链接共用这个 ID。已分配的号码以后不随字表重新排序。

旧编号来自原始 PNG 文件名。例如，项目脚本从 `06592_一_Z_說文‧一部.png` 读出 `06592`、字形标记「一」和分部。标准库的「一」是 [5](5/字形.json)，原文件名可用 JSON 中的 `sourceGlyphId` 与 `original.source` 找回。新旧编号的对应关系见[编号索引](编号索引.js)。

| 文件 | 内容 |
| --- | --- |
| `原图.png` | 与来源逐字节一致的小篆原图。 |
| `字形.svg` | 现有平滑中心线与线宽，保留各笔段的路径和原有 `data-stroke-id`。 |
| `outline.svg` | 有独立填充轮廓的字才有此文件。167 份来自原批次轮廓，15 份由旧矢量索引的已有轮廓路径保存成 SVG。 |
| `字形.json` | `draft-2`，记录编号、字形和来源，并指向处理参数、拆分记录及其核对文件。 |

`processing.split.displayOrder` 依次列出已有展示 SVG 中的笔段编号。它的顺序沿用项目标注或原笔段资料，`writingOrder` 暂留空。打开 `processing.split.source` 可查逐段曲线或骨架，处理方法、线宽和其他参数可从 `processing.centerlineParameters` 查回。有批次标注图的字也记录了 `processing.labelMap` 的位置。JSON 内的来源路径均相对于仓库根目录。

本批有 500 份平滑中心线矢量，其中 168 份沿用 `display_checked`，332 份为 `candidate_needs_review`。独立填充轮廓覆盖 182 字，其余 318 字的 `outline` 为 `null`。旧处理批次里和中心线共用路径的 `outline.svg` 可以从 `processing.batchOutlineFile` 找回。

示例见[一](5/字形.json)、[安](176/字形.json)和[传](359/字形.json)。候选集见[现有 500 字索引](../字库/字表/常用500字.json)，图像及字体来源见[授权说明](../license.html)。
