"""在本机浏览并保存待整理笔段的归类。"""

import argparse
import csv
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import io
import json
import math
from pathlib import Path
import re
import secrets
from threading import Lock
from urllib.parse import unquote, urlsplit
import webbrowser

import 生成结构 as structure
import 笔画定位 as positioning


CSV_PATH = structure.REVIEW / "初分清单.csv"
STANDARD_PATH = structure.STROKES / "标准笔画.json"
PAGE = "/" + structure.PREVIEW.as_posix()


def original_paths(glyph, source):
    width, height = glyph["width"], glyph["height"]
    groups = []
    for command in source["commands"]:
        if command[0] == "M":
            groups.append([])
        groups[-1].append(command)
    return [[(width * (source["x"] + x * source["scaleX"]), height * (source["y"] + y * source["scaleY"]))
             for x, y in structure.sample_path(group)] for group in groups]


def fit_corner_radius(original, template, anchor, scale):
    corner = template["corner"]
    cx, cy = corner["point"]
    ax, ay = anchor
    sx, sy = scale
    samples = [((x - ax) / sx, (y - ay) / sy) for x, y in original]
    turn = [(x, y) for x, y in samples if max(abs(x - cx), abs(y - cy)) <= 0.38]
    if len(turn) < 4:
        return corner["radius"]

    def score(radius):
        segments = structure.path_segments(structure.sample_path(structure.fold_commands(template, radius)))
        error = sum(structure.distance_to_path_sq(p, segments) for p in turn) / len(turn)
        return math.sqrt(error) + 0.04 * abs(radius - corner["radius"])

    steps = range(round(100 * structure.FOLD_RADIUS_MIN), round(100 * structure.FOLD_RADIUS_MAX) + 1)
    return min((step / 100 for step in steps), key=score)


def fit_line_bend(points, start, end):
    dx, dy = end[0] - start[0], end[1] - start[1]
    span_sq = dx*dx + dy*dy
    if not span_sq:
        return None
    samples = []
    for x, y in points:
        px, py = x - start[0], y - start[1]
        t = min(1, max(0, (px*dx + py*dy) / span_sq))
        samples.append((3*(1 - t)**2*t, 3*(1 - t)*t*t, (dx*py - dy*px) / span_sq))
    fit = structure.fit_offset_controls(samples, structure.LINE_BEND_LIMIT)
    span = math.sqrt(span_sq)
    if fit and structure.meaningful_bend(samples, fit, span, span):
        return [structure.rounded(value) for value in fit]
    return None


def fit_curve_handles(points, glyph, template, placement):
    commands = template["commands"]

    def error(factor):
        model = commands if factor == 1 else structure.adjusted_curve(commands, factor)
        placed = structure.sample_path(structure.placed_path(glyph, placement, model))
        segments = structure.path_segments(placed)
        return math.sqrt(sum(structure.distance_to_path_sq(p, segments) for p in points) / len(points))

    default_error = error(1)
    if default_error < 0.15:
        return 1
    low, high = (round(value * 20) for value in structure.CURVE_HANDLE_RANGE)
    errors = {step / 20: error(step / 20) for step in range(low, high + 1) if step != 20}
    best = min(errors, key=lambda factor: errors[factor] + 0.12 * abs(1 - factor))
    return best if default_error - errors[best] >= max(0.12, 0.10 * default_error) else 1


def fit_instance_bend(glyph, paths, template, placement):
    if {"slantControls", "lineBend", "cornerRadius", "curveHandleScale"}.intersection(placement):
        return placement
    observed = [point for path in paths for point in structure.resample(path)]
    if structure.is_line_template(template):
        start, end = structure.placed_path(glyph, placement, template["commands"])
        bend = fit_line_bend(observed, start[1:], end[1:])
        if bend is not None:
            placement["lineBend"] = bend
    elif "corner" in template:
        width, height = glyph["width"], glyph["height"]
        anchor = placement["anchorX"] * width, placement["anchorY"] * height
        scale = placement["scaleX"] * width, placement["scaleY"] * height
        placement["cornerRadius"] = fit_corner_radius(observed, template, anchor, scale)
    else:
        factor = fit_curve_handles(observed, glyph, template, placement)
        if factor != 1:
            placement["curveHandleScale"] = factor
    return placement


def fit_stroke(glyph, source, template, *, paths=None, contacts=()):
    paths = original_paths(glyph, source) if paths is None else paths
    original = [point for path in paths for point in path]
    reference = positioning.PlacementReference(paths, contacts, template)

    def fit_at(placement):
        fitted = fit_instance_bend(glyph, paths, template, placement)
        if "corner" in template:
            return positioning.fit_fold(glyph, fitted, template, reference)
        return positioning.register_placement(glyph, fitted, template, reference)

    if len(paths) == 1:
        start, end = original[0], original[-1]
        dx, dy = abs(end[0] - start[0]), abs(end[1] - start[1])
        tilt = math.tan(math.radians(structure.AXIS_TOLERANCE_DEG))
        if template["id"] == "B01" and dx and dy <= dx * tilt:
            return fit_at(structure.place_line(original, "横", glyph))
        if template["id"] == "B02" and dy and dx <= dy * tilt:
            return fit_at(structure.place_line(original, "竖", glyph))
        if template["id"] in {"B03", "B04"}:
            slant = structure.place_slant(original, glyph, template["id"])
            if slant is not None:
                return fit_at(slant)

    xs, ys = zip(*original)
    txs, tys = zip(*structure.sample_path(template["commands"]))
    min_x, min_y = min(txs), min(tys)
    span_x, span_y = max(txs) - min_x, max(tys) - min_y
    scale_x = (max(xs) - min(xs)) / span_x if span_x else 0
    scale_y = (max(ys) - min(ys)) / span_y if span_y else 0
    anchor_x = min(xs) - min_x * scale_x if span_x else (min(xs) + max(xs)) / 2
    anchor_y = min(ys) - min_y * scale_y if span_y else (min(ys) + max(ys)) / 2
    if (span_x and scale_x <= 0) or (span_y and scale_y <= 0):
        raise ValueError("该笔段缺少所选标准体需要的宽度或高度。")
    anchor, scale = (anchor_x, anchor_y), (scale_x, scale_y)
    placement = structure.place_stroke(template["id"], template["label"], anchor, scale, 0, glyph)
    return fit_at(placement)


def plan(payload):
    if not isinstance(payload, dict):
        raise ValueError("归类请求格式有误。")
    targets = payload.get("strokes")
    requested = payload.get("templateId")
    operation = payload.get("operation", "assign")
    if operation not in ("assign", "remove", "adjustBend"):
        raise ValueError("无法识别这个审核操作，请刷新页面。")
    if not isinstance(targets, list) or not 1 <= len(targets) <= 300 or not isinstance(requested, str):
        raise ValueError("请选择标准体和要归类的笔段。")
    templates = structure.read_json(STANDARD_PATH)["strokes"]
    by_id = {t["id"]: t for t in templates}
    template = by_id.get(requested)
    if template is None:
        raise ValueError("所选标准体已变更，请刷新页面。")
    amount, refit = payload.get("bendAmount", 0), payload.get("refit", False)
    if (operation == "adjustBend" or (operation == "assign" and "bendAmount" in payload)) and (
        "corner" not in template or len(targets) != 1 or type(refit) is not bool
        or type(amount) is not int or not -100 <= amount <= 100
    ):
        raise ValueError("请选择一笔折笔，并填写 −100 到 +100 之间的弧度调整量。")

    reviews = {family: structure.read_json(structure.REVIEW / f"{family}.json")
               for family in structure.PENDING_FAMILIES}
    pending = {(s["glyphId"], s["sourceStrokeId"]): (family, s)
               for family, review in reviews.items() for s in review["strokes"]}
    changed, originals, placements, restored, seen = {}, {}, [], {}, set()
    geometry, previous_folds = {}, []
    for target in targets:
        if not isinstance(target, dict):
            raise ValueError("笔段标记无效。")
        gid, sid = target.get("glyphId"), target.get("sourceStrokeId")
        if type(gid) is not int or gid not in structure.PILOT_IDS or not isinstance(sid, str) or not re.fullmatch(r"S[0-9]+", sid):
            raise ValueError("字形或笔段编号无效。")
        if (gid, sid) in seen:
            raise ValueError("同一个笔段被选择了两次。")
        seen.add((gid, sid))
        path = structure.GLYPHS / str(gid) / f"{gid}.json"
        if path not in changed:
            changed[path] = structure.read_json(path)
            orig = structure.read_json(path.with_name(f"{gid}-orig.json"))
            originals[path] = {s["sourceStrokeId"]: s for s in orig["strokes"]}
        glyph = changed[path]
        source = originals[path].get(sid)
        current = next((s for s in glyph["strokes"] if s["sourceStrokeId"] == sid), None)
        if not current or not source or source["shapeId"] != target.get("shapeId"):
            raise ValueError(f"{glyph['character']} {sid} 的原笔段已变更，请刷新页面。")
        if operation in ("remove", "adjustBend"):
            if current["status"] != "shared" or current.get("templateId") != requested or (gid, sid) in pending:
                raise ValueError(f"{glyph['character']} {sid} 已不在 {requested} 中，请刷新页面。")
            fitted = {k: v for k, v in current.items() if k not in {"sourceStrokeId", "pendingReview"}}
        if operation == "assign" or (operation == "adjustBend" and refit):
            if path not in geometry:
                paths_by_id = {key: original_paths(glyph, value) for key, value in originals[path].items()}
                geometry[path] = paths_by_id, positioning.nearby_contacts(paths_by_id)
            paths_by_id, contacts_by_id = geometry[path]
        if operation == "adjustBend":
            previous_folds.append(dict(fitted))
            if refit:
                reference = positioning.PlacementReference(paths_by_id[sid], contacts_by_id[sid], template)
                fitted = positioning.fit_fold(glyph, fitted, template, reference, keep_ends=True)
            fitted = positioning.adjust_fold_bend(glyph, fitted, template, amount)
            current.update(fitted)
        elif operation == "remove":
            family, entry = restore_review(glyph, source, current, template)
            if entry.get("suggestedTemplateId") not in by_id:
                entry["suggestedTemplateId"] = None
            review_path = structure.REVIEW / f"{family}.json"
            restored[review_path] = reviews[family]
            reviews[family]["strokes"].append(entry)
            current.clear()
            current.update(sourceStrokeId=sid, status="pending", family=family)
        else:
            archive = pending.get((gid, sid))
            if current["status"] != "pending" or not archive or archive[0] != current.get("family"):
                raise ValueError(f"{glyph['character']} {sid} 的待整理记录已变更，请刷新页面。")
            fitted = fit_stroke(glyph, source, template, paths=paths_by_id[sid], contacts=contacts_by_id[sid])
            if amount and "bendAmount" in payload:
                fitted = positioning.adjust_fold_bend(glyph, fitted, template, amount)
            fitted.pop("family")
            current.clear()
            current.update(sourceStrokeId=sid, **fitted, pendingReview={"family": archive[0], "entry": archive[1]})
        placements.append({"glyphId": gid, "sourceStrokeId": sid,
                           "placement": structure.preview_placement(glyph, fitted, template)})
    revision = hashlib.sha256(structure.json_text([operation, template, targets, placements, previous_folds]).encode("utf-8")).hexdigest()
    return {"placements": placements, "revision": revision}, {**changed, **restored}, templates


def restore_review(glyph, source, current, template):
    archive = current.get("pendingReview")
    if archive:
        family, entry = archive["family"], dict(archive["entry"])
    else:
        family = {"曲线": "曲线", "多子路径": "多子路径", "闭合": "闭环待判"}.get(
            source["geometryClass"], structure.RETURNED_FAMILY)
        label = f'{template["id"]} {template["label"]}'
        entry = {"draftClass": f"移出 · {label}", "draftBasis": "已还原字内原中心线，可重新审核归类。",
                 "draftConfidence": "重新待核", "draftSourceClass": label,
                 "suggestedTemplateId": None, "note": "从共享标准体移回待整理。"}
    entry.update(glyphId=glyph["id"], character=glyph["character"],
                 sourceStrokeId=source["sourceStrokeId"], shapeId=source["shapeId"])
    return family, entry


def update_csv():
    fields = ["字形ID", "汉字", "笔段", "原路径编号", "待整理类型", "初分候选类别", "建议标准体编号",
              "复核状态", "参考类别", "分类依据", "旧备注"]
    rows = []
    for family in structure.PENDING_FAMILIES:
        for s in structure.read_json(structure.REVIEW / f"{family}.json")["strokes"]:
            rows.append([s["glyphId"], s["character"], s["sourceStrokeId"], s["shapeId"], family,
                         s.get("draftClass", ""), s.get("suggestedTemplateId") or "", s.get("draftConfidence", ""),
                         s.get("draftSourceClass", ""), s.get("draftBasis", ""), s.get("note", "")])
    text = io.StringIO(newline="")
    writer = csv.writer(text)
    writer.writerow(fields)
    writer.writerows(sorted(rows, key=lambda row: (row[4], row[5], row[0], int(row[2][1:]))))
    structure.safe(CSV_PATH).write_bytes(text.getvalue().encode("utf-8-sig"))


def save(payload):
    proposal, changed, templates = plan(payload)
    if proposal["revision"] != payload.get("revision"):
        raise ValueError("归类预览已变化，请重新选择标准体后再确认。")
    paths = {*changed, CSV_PATH, structure.PREVIEW,
             *(structure.REVIEW / f"{family}.json" for family in structure.PENDING_FAMILIES),
             *(structure.INDEX / f'{template["id"]}.json' for template in templates)}
    backups = {}
    for relative in paths:
        path = structure.safe(relative)
        backups[path] = path.read_bytes() if path.is_file() else None
    try:
        for path, record in changed.items():
            structure.emit(path, structure.json_text(record), False)
        structure.generate()
        update_csv()
        structure.generate(check=True)
    except Exception:
        for path, original in backups.items():
            if original is None:
                path.unlink(missing_ok=True)
            elif not path.is_file() or path.read_bytes() != original:
                path.write_bytes(original)
        raise
    return {"saved": len(proposal["placements"])}


class ReviewHandler(BaseHTTPRequestHandler):
    def reply(self, code, content, mime="application/json; charset=utf-8"):
        self.send_response(code)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(content)

    def reply_json(self, code, data):
        self.reply(code, json.dumps(data, ensure_ascii=False).encode("utf-8"))

    def valid_host(self):
        return self.headers.get("Host") == f"127.0.0.1:{self.server.server_port}"

    def do_GET(self):
        if not self.valid_host():
            self.reply_json(403, {"error": "请通过本机归类入口打开。"})
            return
        path = unquote(urlsplit(self.path).path)
        if path in ("/", PAGE):
            with self.server.review_lock:
                page = structure.safe(structure.PREVIEW).read_text(encoding="utf-8")
            page = page.replace('data-review-token=""', f'data-review-token="{self.server.token}"', 1)
            self.reply(200, page.encode("utf-8"), "text/html; charset=utf-8")
            return
        relative = Path(path.lstrip("/"))
        # 只放行两类静态文件：0-字库/原始字形.zip 里的原图 PNG，和 2-字形/标准字库.zip 里的 <ID>/outline.svg
        is_original = (relative.parent == structure.ORIGINALS and relative.suffix == ".png")
        is_outline = (relative.parent.parent == structure.STANDARD and relative.name == "outline.svg")
        mime = "image/png" if is_original else "image/svg+xml" if is_outline else None
        if mime:
            try:
                if structure.is_file(relative):
                    self.reply(200, structure.read_bytes(relative), mime)
                    return
            except (OSError, ValueError):
                pass
        self.reply_json(404, {"error": "找不到这个文件。"})

    def do_POST(self):
        origin = f"http://127.0.0.1:{self.server.server_port}"
        token = self.headers.get("X-Review-Token", "")
        if (not self.valid_host() or self.headers.get("Origin") != origin
                or not secrets.compare_digest(token.encode("utf-8"), self.server.token.encode("utf-8"))):
            self.reply_json(403, {"error": "归类页面已失效，请从本机入口重新打开。"})
            return
        handlers = {"/review/preview": lambda payload: plan(payload)[0], "/review/save": save}
        handler = handlers.get(self.path)
        if handler is None:
            self.reply_json(404, {"error": "找不到这个操作。"})
            return
        try:
            count = int(self.headers.get("Content-Length", "0"))
            if not 0 < count <= 65536:
                raise ValueError("归类请求大小无效。")
            payload = json.loads(self.rfile.read(count))
            with self.server.review_lock:
                result = handler(payload)
        except ValueError as error:
            self.reply_json(400, {"error": str(error)})
            return
        except (OSError, KeyError) as error:
            self.log_error("Review error: %s", error)
            self.reply_json(500, {"error": "读取或保存资料失败，请检查本机归类窗口。"})
            return
        self.reply_json(200, result)


class ReviewServer(ThreadingHTTPServer):
    def __init__(self, port=0):
        super().__init__(("127.0.0.1", port), ReviewHandler)
        self.token = secrets.token_urlsafe(32)
        self.review_lock = Lock()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--no-browser", action="store_true", help="仅启动本机服务")
    parser.add_argument("--port", type=int, default=0, help="本机端口，默认自动分配")
    args = parser.parse_args()
    with ReviewServer(args.port) as server:
        url = f"http://127.0.0.1:{server.server_port}/"
        print(f"待审核归类已启动：{url}\n使用期间请保留此窗口。按 Ctrl+C 可以结束。", flush=True)
        if not args.no_browser and not webbrowser.open(url):
            print("请复制上方地址到浏览器。", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
