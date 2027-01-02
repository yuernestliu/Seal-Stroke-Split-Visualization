"""核对前 100 字的逐字笔画记录并生成结构预览。"""

import argparse
from collections import Counter
from fractions import Fraction
import json
import math
from pathlib import Path
import re
from xml.etree import ElementTree as ET
import zipfile


ROOT = Path(__file__).absolute().parents[2]
STANDARD = Path("2-字形/标准字库.zip")
ANALYSIS = Path("3-笔画")
GLYPHS = ANALYSIS / "1-单字"
STROKES = ANALYSIS / "2-标准笔画"
INDEX = STROKES / "索引"
REVIEW = STROKES / "待整理"
PREVIEW = ANALYSIS / "预览.html"
BATCH = Path("2-字形/处理批次/current-167.zip")   # 处理批次和原图都打包成 zip，路径可以穿过 zip
ORIGINALS = Path("0-字库/原始字形.zip")
PILOT_IDS = range(1,101)
AXIS_TOLERANCE_DEG = 10
REVIEW_BAND_DEG = 2
SAMPLES = 33
BOX_MAX_RADIUS = 0.82
BOX_MAX_ERROR = 0.075
ROUND_MIN_RADIUS = 0.90
ROUND_MAX_ERROR = 0.08
EDGE_MAX_DEVIATION = 0.055
FOLD_RADIUS_MIN = 0.06
FOLD_RADIUS_MAX = 0.40
FOLD_ANGLE_RANGE = (60, 125)
LINE_BEND_LIMIT = 0.24
CURVE_HANDLE_RANGE = (0.65, 1.35)
RETURNED_FAMILY = "移回待整理"
PENDING_FAMILIES = ("曲线", "闭环待判", "多子路径", RETURNED_FAMILY)
SVG = "{http://www.w3.org/2000/svg}"
TOKEN = re.compile(r"[MLQ]|[-+]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][-+]?[0-9]+)?")
ARITY = {"M": 2, "L": 2, "Q": 4}


def safe(relative):
    path = Path(relative)
    if path.is_absolute() or any(p == ".." or p.startswith("_FORBIDDEN_") for p in path.parts):
        raise ValueError("Path outside permitted scope")
    result = ROOT
    for part in path.parts:
        # 保留旧记录中的相对引用，只在读取或写入时转换目录名。
        if result == ROOT:
            part = {"0-字库": "0-字库-[冻结]", "3-笔画": "3-笔画-[暂缓]"}.get(part, part)
        result /= part
        if result.is_symlink():
            raise ValueError("Symbolic link outside permitted scope")
    return result


_ZIPS = {}


def zip_member(relative):
    """路径穿过 zip（如 2-字形/处理批次/current-167.zip/S06592/outline.svg）时返回 (zip 文件, 成员名)，否则 None。"""
    parts = Path(relative).parts
    for i, part in enumerate(parts[:-1]):
        if part.endswith(".zip"):
            zpath = safe(Path(*parts[:i + 1]))
            if zpath not in _ZIPS:
                _ZIPS[zpath] = zipfile.ZipFile(zpath)
            return _ZIPS[zpath], "/".join(parts[i + 1:])
    return None


def read_bytes(relative):
    hit = zip_member(relative)
    return hit[0].read(hit[1]) if hit else safe(relative).read_bytes()


def is_file(relative):
    hit = zip_member(relative)
    if hit is None:
        return safe(relative).is_file()
    try:
        hit[0].getinfo(hit[1])
        return True
    except KeyError:
        return False


def read_json(relative):
    return json.loads(read_bytes(relative).decode("utf-8"))


def read_svg(relative):
    root = ET.fromstring(read_bytes(relative))
    if root.tag != SVG + "svg" or any(p.tag != SVG + "path" for p in root):
        raise ValueError(f"Expected an SVG made of paths: {relative}")
    return root


def parse_path(path):
    tokens = TOKEN.findall(path)
    if TOKEN.sub("", path).replace(",", "").strip():
        raise ValueError(f"Unsupported path: {path}")
    commands = []
    cursor = 0
    while cursor < len(tokens):
        op = tokens[cursor]
        count = ARITY.get(op)
        if count is None or cursor + count >= len(tokens):
            raise ValueError(f"Unsupported or incomplete command in {path}")
        values = tuple(Fraction(t) for t in tokens[cursor + 1:cursor + 1 + count])
        commands.append((op, *values))
        cursor += count + 1
    if not commands or commands[0][0] != "M":
        raise ValueError("A stroke path must begin with M")
    return commands


def normalise(commands, view_box):
    vx, vy, width, height = view_box
    bottom = vy + height
    xs = [x for command in commands for x in command[1::2]]
    ys = [bottom - y for command in commands for y in command[2::2]]
    left, low = min(xs), min(ys)
    span_x, span_y = max(xs) - left, max(ys) - low
    geometry = []
    for op, *coordinates in commands:
        pairs = []
        for x, y in zip(coordinates[::2], coordinates[1::2]):
            pairs.extend(((x - left) / span_x if span_x else Fraction(0),
                          (bottom - y - low) / span_y if span_y else Fraction(0)))
        geometry.append((op, *pairs))
    placement = {"x": (left - vx) / width, "y": low / height,
                 "scaleX": span_x / width, "scaleY": span_y / height}
    return tuple(geometry), placement


def classify(geometry):
    if sum(command[0] == "M" for command in geometry) > 1:
        return "多子路径"
    points = [(x,y) for command in geometry for x,y in zip(command[1::2],command[2::2])]
    start, end = points[0], points[-1]
    if all(point == start for point in points):
        return "点状"
    if end == start:
        return "闭合"
    dx, dy = end[0] - start[0], end[1] - start[1]
    cross = [(x - start[0]) * dy - (y - start[1]) * dx for x,y in points]
    along = [(x - start[0]) * dx + (y - start[1]) * dy for x,y in points]
    if not any(cross) and along == sorted(along):
        if not dy:
            return "横直线"
        if not dx:
            return "纵直线"
        return "斜直线"
    return "曲线" if any(command[0] == "Q" for command in geometry) else "折线"


def rounded(value):
    return round(float(value), 10)


def straight_candidate(geometry_class, commands):
    if geometry_class not in {"横直线", "纵直线", "斜直线"}:
        return None
    x0,y0 = commands[0][-2:]
    x1,y1 = commands[-1][-2:]
    angle = math.degrees(math.atan2(float(y0 - y1),float(x1 - x0)))
    from_horizontal = abs((angle + 90) % 180 - 90)
    from_axis = min(from_horizontal,90 - from_horizontal)
    if from_axis <= AXIS_TOLERANCE_DEG:
        family = "横" if from_horizontal < 45 else "竖"
    else:
        family = "斜"
    return {"family":family, "directionAngleDeg":round(angle,2),
            "nearThreshold":abs(from_axis - AXIS_TOLERANCE_DEG) <= REVIEW_BAND_DEG}


def centreline_groups(root):
    groups = {}
    for path in root:
        stroke_id = path.attrib["data-stroke-id"]
        groups.setdefault(stroke_id, []).extend(parse_path(path.attrib["d"]))
    return groups


def resample(points):
    lengths = [0.0]
    for a,b in zip(points,points[1:]):
        lengths.append(lengths[-1] + math.dist(a,b))
    if not lengths[-1]:
        return [points[0]] * SAMPLES
    samples = []
    segment = 1
    for i in range(SAMPLES):
        distance = lengths[-1] * i / (SAMPLES - 1)
        while segment < len(points) - 1 and lengths[segment] < distance:
            segment += 1
        run = lengths[segment] - lengths[segment - 1]
        t = (distance - lengths[segment - 1]) / run if run else 0
        a,b = points[segment - 1:segment + 1]
        samples.append((a[0] + t * (b[0] - a[0]),a[1] + t * (b[1] - a[1])))
    return samples


def map_commands(commands, transform):
    return [(op, *(c for x,y in zip(values[::2],values[1::2]) for c in transform(x,y)))
            for op,*values in commands]


def sample_path(commands):
    points = []
    for op,*coords in commands:
        if op in ("M","L"):
            points.append(tuple(coords))
        else:
            x0,y0 = points[-1]
            if op == "Q":
                cx,cy,x1,y1 = coords
                for t in (i / 16 for i in range(1,17)):
                    s = 1 - t
                    points.append((s*s*x0 + 2*s*t*cx + t*t*x1,s*s*y0 + 2*s*t*cy + t*t*y1))
            elif op == "C":
                ax,ay,bx,by,x1,y1 = coords
                for t in (i / 16 for i in range(1,17)):
                    s = 1 - t
                    points.append((s**3*x0 + 3*s*s*t*ax + 3*s*t*t*bx + t**3*x1,
                                   s**3*y0 + 3*s*s*t*ay + 3*s*t*t*by + t**3*y1))
            else:
                raise ValueError(f"Unsupported command {op}")
    return points


def fold_commands(template, radius):
    corner = template["corner"]
    cx, cy = corner["point"]
    factor = radius / corner["radius"]
    start, *bend, end = template["commands"]
    return [start, *map_commands(bend, lambda x, y: (cx + (x - cx) * factor, cy + (y - cy) * factor)), end]


def valid_fold_radius(value):
    return type(value) in {int, float} and FOLD_RADIUS_MIN <= value <= FOLD_RADIUS_MAX


def fold_points(glyph, placement, template):
    width, height = glyph["width"], glyph["height"]
    if "foldJoint" in placement:
        cx, cy, ex, ey = placement["foldJoint"]
        return (placement["anchorX"] * width, placement["anchorY"] * height), (cx*width, cy*height), (ex*width, ey*height)
    start, joint, end = placed_path(glyph, placement, [template["commands"][0], ("L", *template["corner"]["point"]),
                                                        template["commands"][-1]])
    return start[1:], joint[1:], end[1:]


def fold_angle(points):
    start, joint, end = points
    ax, ay = start[0] - joint[0], start[1] - joint[1]
    bx, by = end[0] - joint[0], end[1] - joint[1]
    return math.degrees(math.atan2(abs(ax*by - ay*bx), ax*bx + ay*by))


def place_fold_points(glyph, placement, points):
    start, joint, end = points
    width, height = glyph["width"], glyph["height"]
    xs, ys = zip(*points)
    return {**placement, "anchorX": rounded(start[0]/width), "anchorY": rounded(start[1]/height),
            "scaleX": rounded((max(xs) - min(xs))/width), "scaleY": rounded((max(ys) - min(ys))/height),
            "rotationDeg": 0,
            "foldJoint": [rounded(joint[0]/width), rounded(joint[1]/height), rounded(end[0]/width), rounded(end[1]/height)]}


def change_fold_angle(points, angle):
    start, joint, end = points
    dx, dy = end[0] - start[0], end[1] - start[1]
    span = math.hypot(dx, dy)
    ux, uy = dx/span, dy/span
    x, y = joint[0] - start[0], joint[1] - start[1]
    along = min(0.98*span, max(0.02*span, x*ux + y*uy))
    side = math.copysign(1, -x*uy + y*ux)
    low, high = 0.0, 2*span
    for _ in range(30):
        rise = (low + high)/2
        turn = (start[0] + ux*along - side*uy*rise, start[1] + uy*along + side*ux*rise)
        if fold_angle((start, turn, end)) > angle:
            low = rise
        else:
            high = rise
    return start, turn, end


def angled_fold_path(points, radius):
    start, joint, end = points
    p = tuple(c + radius*(x - c) for c, x in zip(joint, start))
    q = tuple(c + radius*(x - c) for c, x in zip(joint, end))
    half_turn = math.radians(180 - fold_angle(points))/2
    handle = 4 * math.tan(half_turn/2) / (3 * math.tan(half_turn))
    a = tuple(x + handle*(c - x) for x, c in zip(p, joint))
    b = tuple(x + handle*(c - x) for x, c in zip(q, joint))
    return [("M", *start), ("L", *p), ("C", *a, *b, *q), ("L", *end)]


def is_line_template(template):
    return len(template["commands"]) == 2 and template["commands"][1][0] == "L"


def adjusted_curve(commands, factor):
    adjusted = []
    for op, *coords in commands:
        if op in {"Q", "C"}:
            start, end = adjusted[-1][-2:], coords[-2:]
            if op == "Q":
                a = [x + 2*(c - x)/3 for x, c in zip(start, coords[:2])]
                b = [x + 2*(c - x)/3 for x, c in zip(end, coords[:2])]
            else:
                a, b = coords[:2], coords[2:4]
            first = [x + factor*(c - x) for x, c in zip(start, a)]
            second = [x + factor*(c - x) for x, c in zip(end, b)]
            adjusted.append(("C", *first, *second, *end))
        else:
            adjusted.append((op, *coords))
    return adjusted


def placed_path(glyph, placement, commands):
    width, height = glyph["width"], glyph["height"]
    ax, ay = placement["anchorX"] * width, placement["anchorY"] * height
    sx, sy = placement["scaleX"] * width, placement["scaleY"] * height
    angle = math.radians(placement["rotationDeg"])
    c, s = math.cos(angle), math.sin(angle)
    return map_commands(commands, lambda x, y: (ax + x*sx*c - y*sy*s, ay + x*sx*s + y*sy*c))


def fitted_path(glyph, placement, template):
    commands = template["commands"]
    if "foldJoint" in placement:
        return angled_fold_path(fold_points(glyph, placement, template), placement.get("cornerRadius", template["corner"]["radius"]))
    if "lineBend" in placement:
        start, end = placed_path(glyph, placement, commands)
        x, y = start[1:]
        ex, ey = end[1:]
        dx, dy = ex - x, ey - y
        a, b = placement["lineBend"]
        return [start, ("C", x + dx/3 - dy*a, y + dy/3 + dx*a,
                        ex - dx/3 - dy*b, ey - dy/3 + dx*b, ex, ey)]
    if "slantControls" in placement:
        _, x, y = commands[-1]
        a, b = placement["slantControls"]
        commands = [("M", 0, 0), ("C", x*a, y/3, x*b, 2*y/3, x, y)]
    elif "cornerRadius" in placement:
        commands = fold_commands(template, placement["cornerRadius"])
    elif "curveHandleScale" in placement:
        commands = adjusted_curve(commands, placement["curveHandleScale"])
    return placed_path(glyph, placement, commands)


def path_segments(points):
    segments = []
    for (x, y), (end_x, end_y) in zip(points, points[1:]):
        dx, dy = end_x - x, end_y - y
        squared = dx*dx + dy*dy
        if squared:
            segments.append((x, y, dx, dy, 1/squared))
    return segments


def nearest_on_path(point, segments):
    x, y = point
    best, nearest = math.inf, point
    for ax, ay, dx, dy, inv_length in segments:
        px, py = x - ax, y - ay
        t = min(1, max(0, (px*dx + py*dy) * inv_length))
        squared = (px - t*dx)**2 + (py - t*dy)**2
        if squared < best:
            best, nearest = squared, (ax + t*dx, ay + t*dy)
    return nearest, best


def distance_to_path_sq(point, segments):
    return nearest_on_path(point, segments)[1]


def preview_placement(glyph, placement, template):
    preview = {**placement, "bendPercent": 0}
    if "corner" in template:
        preview["foldAngleDeg"] = round(fold_angle(fold_points(glyph, placement, template)), 1)
    if not {"lineBend", "slantControls", "cornerRadius", "curveHandleScale", "foldJoint"}.intersection(placement):
        return preview
    path = fitted_path(glyph, placement, template)
    reference = sample_path(placed_path(glyph, placement, template["commands"]))
    width, height = (max(axis) - min(axis) for axis in zip(*reference))
    span = math.hypot(width, height)
    segments = path_segments(reference)
    if span and segments:
        maximum = max(distance_to_path_sq(p, segments) for p in sample_path(path))
        preview["bendPercent"] = round(100 * math.sqrt(maximum) / span, 1)
    preview["fittedCommands"] = [(op, *(rounded(n) for n in coords)) for op, *coords in path]
    return preview


def place_stroke(template_id, family, anchor, scale, angle, glyph):
    x,y = anchor
    sx,sy = scale
    return {"status":"shared","templateId":template_id,"family":family,
            "anchorX":rounded(x/glyph["width"]),"anchorY":rounded(y/glyph["height"]),
            "scaleX":rounded(sx/glyph["width"]),"scaleY":rounded(sy/glyph["height"]),
            "rotationDeg":rounded(math.degrees(angle))}


def place_line(points, family, glyph):
    if family == "横":
        start,end = sorted((points[0],points[-1]))
        angle = math.atan2(end[1]-start[1],end[0]-start[0])
        return place_stroke("B01","横线",start,(math.dist(start,end),0),angle,glyph)
    start,end = sorted((points[0],points[-1]),key=lambda point:-point[1])
    dx,dy = end[0]-start[0],end[1]-start[1]
    if family == "竖":
        angle = math.atan2(dx,-dy)
        return place_stroke("B02","竖线",start,(0,math.dist(start,end)),angle,glyph)
    template,family = ("B03","左斜线") if dx < 0 else ("B04","右斜线")
    return place_stroke(template,family,start,(abs(dx),abs(dy)),0,glyph)


def place_slant(points, glyph, template_id):
    start, end = sorted((points[0], points[-1]), key=lambda point: -point[1])
    dx, height = end[0] - start[0], start[1] - end[1]
    if height <= 0 or dx == 0 or (dx < 0) != (template_id == "B03"):
        return None
    placement = place_line(points, "斜", glyph)
    width = abs(dx)
    chord = math.hypot(width, height)
    samples = []
    for x, y in resample(points):
        t = min(1, max(0, (start[1] - y) / height))
        samples.append((3 * (1 - t)**2 * t, 3 * (1 - t) * t**2, (x - start[0]) / dx - t))

    # y 线性推进，拟合两个控制点的横向位置，保留两端和笔身的轻弯。
    limit = LINE_BEND_LIMIT * chord / width
    controls = fit_offset_controls(samples, limit)
    if controls is None:
        return placement
    d1, d2 = controls
    c1, c2 = max(0, min(1, 1/3 + d1)), max(0, min(1, 2/3 + d2))
    if c1 > c2:
        c1 = c2 = (c1 + c2) / 2
    if meaningful_bend(samples, (c1 - 1/3, c2 - 2/3), width, chord):
        placement["slantControls"] = [rounded(c1), rounded(c2)]
    return placement


def fit_offset_controls(samples, limit):
    aa = sum(a*a for a, _, _ in samples)
    ab = sum(a*b for a, b, _ in samples)
    bb = sum(b*b for _, b, _ in samples)
    ar = sum(a*r for a, _, r in samples)
    br = sum(b*r for _, b, r in samples)
    det = aa*bb - ab*ab
    if det <= 1e-8:
        return None
    d1 = max(-limit, min(limit, (ar*bb - br*ab) / det))
    d2 = max(-limit, min(limit, (br*aa - ar*ab) / det))
    return d1, d2


def meaningful_bend(samples, controls, offset_scale, chord):
    d1, d2 = controls
    offsets = [a*d1 + b*d2 for a, b, _ in samples]
    straight_error = sum(r*r for _, _, r in samples)
    curved_error = sum((r - offset)**2 for (_, _, r), offset in zip(samples, offsets))
    return (offset_scale * max(abs(offset) for offset in offsets) >= max(0.8, 0.018 * chord)
            and curved_error <= 0.65 * straight_error)


def rounded_box_error(points, radius):
    distances = []
    for x, y in points:
        dx, dy = abs(x) - 1 + radius, abs(y) - 1 + radius
        distance = math.hypot(max(dx, 0), max(dy, 0)) + min(max(dx, dy), 0) - radius
        distances.append(distance)
    return math.sqrt(sum(distance ** 2 for distance in distances) / len(distances))


def has_straight_edge(points, axis, sign):
    # 取每侧中间的 45%，用截线找边缘，避免把圆角纳入直边检测。
    coordinates = [(point[axis], sign * point[1 - axis]) for point in points]
    edge = []
    for position in (-0.45, -0.30, -0.15, 0, 0.15, 0.30, 0.45):
        crossings = [y0 + (y1 - y0) * (position - x0) / (x1 - x0)
                     for (x0, y0), (x1, y1) in zip(coordinates, coordinates[1:])
                     if x0 != x1 and min(x0, x1) <= position <= max(x0, x1)]
        edge.append(max(crossings, default=-1))
    rise = edge[-1] - edge[0]
    deviation = max(abs(y - (edge[0] + rise * i / 6)) for i, y in enumerate(edge))
    return min(edge) >= 0.65 and abs(rise) <= 0.24 and deviation <= EDGE_MAX_DEVIATION


def place_loop(points, glyph):
    xs,ys = zip(*points)
    left,bottom = min(xs),min(ys)
    width,height = max(xs)-left,max(ys)-bottom
    if not width or not height:
        return {"status":"pending","family":"闭环待判"}
    normalized = [(2 * (x - left) / width - 1, 2 * (y - bottom) / height - 1) for x, y in points]
    scaled = resample(normalized)
    # 圆角半径从 0 到 1 时，模型从直角方框连续变为圆。
    errors = [rounded_box_error(scaled, step / 100) for step in range(101)]
    best = min(range(len(errors)), key=errors.__getitem__)
    radius = best / 100
    horizontal = any(has_straight_edge(normalized, 0, sign) for sign in (-1, 1))
    vertical = any(has_straight_edge(normalized, 1, sign) for sign in (-1, 1))
    if horizontal and vertical and radius <= BOX_MAX_RADIUS and errors[best] <= BOX_MAX_ERROR:
        template, family = "B06", "方块"
    elif not horizontal and not vertical and radius >= ROUND_MIN_RADIUS and errors[-1] <= ROUND_MAX_ERROR:
        template, family = "B05", "圆圈"
    else:
        return {"status":"pending","family":"闭环待判"}
    return place_stroke(template,family,(left,bottom+height/2),(width,height),0,glyph)


def standardize(glyphs, shapes, originals):
    by_shape = {shape["id"]:shape for shape in shapes}
    for glyph in glyphs:
        (vx,vy,_,height), groups = originals[glyph["id"]]
        for stroke in glyph["strokes"]:
            geometry = by_shape[stroke["shapeId"]]["geometryClass"]
            candidate = stroke["classificationCandidate"]
            if not candidate and geometry != "闭合":
                stroke["standard"] = {"status":"pending","family":geometry}
                continue
            commands = map_commands(groups[stroke["sourceStrokeId"]],
                                    lambda x,y:(float(x-vx),float(vy+height-y)))
            points = sample_path(commands)
            stroke["standard"] = place_line(points,candidate["family"],glyph) if candidate else place_loop(points,glyph)


def extract():
    source_index = read_bytes(STANDARD / "编号索引.js").decode("utf-8")
    index = json.JSONDecoder().raw_decode(source_index[source_index.index("{"):])[0]
    glyphs, shapes, originals = [], {}, {}
    for number in PILOT_IDS:
        key = str(number)
        original_id = index[key]
        std = STANDARD / key / "字形.json"
        record = read_json(std)
        if record["id"] != number or record["sourceGlyphId"] != original_id:
            raise ValueError(f"Standard ID mismatch: {key}")
        outline = record["outline"]
        if not outline or outline["kind"] != "filled_outline":
            raise ValueError(f"Pilot glyph is missing its batch outline: {key}")
        directory = BATCH / original_id
        if Path(outline["source"]) != directory / "outline.svg":
            raise ValueError(f"Unexpected outline batch: {key}")
        centerline_path = directory / "site-solid.svg"
        svg = read_svg(centerline_path)
        reference_outline = STANDARD / key / "outline.svg"
        outline_paths = read_svg(reference_outline)
        groups = centreline_groups(svg)
        if set(groups) != {p.attrib["data-stroke-id"] for p in outline_paths}:
            raise ValueError(f"Outline and display disagree on stroke IDs: {key}")
        current = read_json(directory / "current-skeleton.json")
        expected = [(p.attrib["data-stroke-id"], p.attrib["d"]) for p in svg]
        if expected != [(e["stroke_id"],e["d"]) for e in current["edges"]]:
            raise ValueError(f"Current skeleton and display disagree: {key}")
        old = read_json(directory / "skeleton.json")
        legacy_ids = list(dict.fromkeys(edge["source_stroke_id"] for edge in old["edges"]))
        view_box = tuple(Fraction(n) for n in svg.attrib["viewBox"].split())
        vx,vy,width,height = view_box
        if width <= 0 or height <= 0:
            raise ValueError(f"Invalid source canvas: {key}")
        strokes = []
        for stroke_id, commands in groups.items():
            geometry, placement = normalise(commands,view_box)
            if any(value < 0 for value in placement.values()) or placement["x"] + placement["scaleX"] > 1 or placement["y"] + placement["scaleY"] > 1:
                raise ValueError(f"Stroke control points outside source canvas: {key} {stroke_id}")
            if geometry not in shapes:
                shapes[geometry] = {
                    "id": f"P{len(shapes) + 1:04d}",
                    "geometryClass": classify(geometry),
                    "commands": [[op, *(rounded(value) for value in values)] for op,*values in geometry],
                    "occurrences": 0,
                }
            shape = shapes[geometry]
            shape["occurrences"] += 1
            strokes.append({"sourceStrokeId": stroke_id, "shapeId": shape["id"],
                            **{name:rounded(value) for name,value in placement.items()},
                            "classificationCandidate":straight_candidate(shape["geometryClass"],commands)})
        source = {
            "centerline": centerline_path.as_posix(),
            "outline": reference_outline.as_posix(),
            "original": (ORIGINALS / f"{original_id}.png").as_posix(),
            "originalViewBoxOrigin": [rounded(vx),rounded(vy)],
        }
        if not is_file(source["original"]):
            raise ValueError(f"Pilot glyph is missing its raw image: {key}")
        if record["vector"]["source"] != centerline_path.as_posix():
            source["usesDifferentVersionFromStandardCenterline"] = True
        if list(groups) != legacy_ids:
            source["legacySkeletonStrokeIds"] = legacy_ids
        glyphs.append({"id": number, "character": record["character"], "width": rounded(width),
                       "height": rounded(height), "strokeCount": len(strokes), "writingOrder": None,
                       "strokes": strokes, "source": source})
        originals[number] = (view_box,groups)
    return glyphs, list(shapes.values()), originals


def verify(glyphs, shapes, originals):
    by_id = {shape["id"]: shape for shape in shapes}
    count = Counter()
    max_error = 0.0
    for glyph in glyphs:
        (vx,vy,width,height), groups = originals[glyph["id"]]
        if list(groups) != [stroke["sourceStrokeId"] for stroke in glyph["strokes"]]:
            raise ValueError("Stroke order disagrees with the source")
        for stroke in glyph["strokes"]:
            count[stroke["shapeId"]] += 1
            reference = groups[stroke["sourceStrokeId"]]
            template = by_id[stroke["shapeId"]]["commands"]
            if len(reference) != len(template):
                raise ValueError("Stroke command count changed")
            for (expected_op,*expected),(op,*points) in zip(reference,template):
                if op != expected_op or len(points) != len(expected):
                    raise ValueError("Stroke command changed")
                for u,v,x,y in zip(points[::2],points[1::2],expected[::2],expected[1::2]):
                    rebuilt_x = float(vx) + glyph["width"] * (stroke["x"] + stroke["scaleX"] * u)
                    rebuilt_y = float(vy) + glyph["height"] * (1 - stroke["y"] - stroke["scaleY"] * v)
                    max_error = max(max_error,abs(rebuilt_x - float(x)),abs(rebuilt_y - float(y)))
    if max_error > 1e-6 or any(count[s["id"]] != s["occurrences"] for s in shapes):
        raise ValueError(f"Reconstruction or occurrence audit failed: {max_error}")
    return max_error


def verify_standard(glyphs, templates, originals):
    by_id = {template["id"]:template for template in templates}
    for glyph in glyphs:
        (vx,vy,_,height), groups = originals[glyph["id"]]
        for stroke in glyph["strokes"]:
            placement = stroke["standard"]
            if placement["status"] == "pending":
                if "templateId" in placement:
                    raise ValueError("A pending stroke cannot cite a shared template")
                continue
            template = by_id[placement["templateId"]]
            width,height_px = glyph["width"],glyph["height"]
            anchor = (placement["anchorX"]*width,placement["anchorY"]*height_px)
            sx,sy = placement["scaleX"]*width,placement["scaleY"]*height_px
            angle = math.radians(placement["rotationDeg"])
            cos,sin = math.cos(angle),math.sin(angle)
            fitted = sample_path(map_commands(template["commands"],lambda u,v:(
                anchor[0]+u*sx*cos-v*sy*sin,anchor[1]+u*sx*sin+v*sy*cos)))
            source = sample_path(map_commands(groups[stroke["sourceStrokeId"]],
                                             lambda x,y:(float(x-vx),float(vy+height-y))))
            if math.dist(fitted[0],anchor) > 1e-6:
                raise ValueError("Rotation moved the template anchor")
            if abs(placement["rotationDeg"]) > AXIS_TOLERANCE_DEG + 1e-8:
                raise ValueError("The standard rotation exceeded the pilot limit")
            if template["label"] in {"横线","竖线","左斜线","右斜线"}:
                exact = max(math.dist(fitted[0],source[0]),math.dist(fitted[-1],source[-1]))
                reversed_order = max(math.dist(fitted[0],source[-1]),math.dist(fitted[-1],source[0]))
                if min(exact,reversed_order) > 1e-6:
                    raise ValueError("A shared line changed its endpoints")
            else:
                for original,standard in zip(zip(*source),zip(*fitted)):
                    if max(abs(min(original)-min(standard)),abs(max(original)-max(standard))) > 1e-6:
                        raise ValueError("A shared loop changed its bounds")


def statistics(glyphs,shapes,templates):
    distribution = Counter(g["strokeCount"] for g in glyphs)
    geometry = Counter()
    candidates = Counter()
    borderline = 0
    shared_families = Counter()
    pending_families = Counter()
    for glyph in glyphs:
        for stroke in glyph["strokes"]:
            candidate = stroke.get("classificationCandidate")
            if candidate:
                candidates[candidate["family"]] += 1
                borderline += candidate["nearThreshold"]
            standard = stroke["standard"]
            counts = shared_families if standard["status"] == "shared" else pending_families
            counts[standard["family"]] += 1
    for shape in shapes:
        geometry[shape["geometryClass"]] += shape["occurrences"]
    return {
        "glyphCount": len(glyphs),
        "strokeCount": sum(distribution.elements()),
        "minStrokes": min(distribution),
        "maxStrokes": max(distribution),
        "shapeCount": len(shapes),
        "reusedShapes": sum(s["occurrences"] > 1 for s in shapes),
        "displayPathCount": sum(s["occurrences"] * sum(c[0] == "M" for c in s["commands"]) for s in shapes),
        "strokeCountDistribution": dict(sorted(distribution.items())),
        "geometryClassOccurrences": dict(geometry.most_common()),
        "straightFamilyCandidates": dict(candidates),
        "nearClassificationThreshold": borderline,
        "sharedTemplateCount": len(templates),
        "sharedStrokeCount": sum(shared_families.values()),
        "pendingStrokeCount": sum(pending_families.values()),
        "sharedStrokeFamilies": dict(shared_families.most_common()),
        "pendingStrokeFamilies": dict(pending_families.most_common()),
    }


def json_text(data):
    return json.dumps(data, ensure_ascii=False, indent=2) + "\n"


def original_record(glyph, by_shape):
    record = {key: value for key, value in glyph.items() if key not in {"strokes", "writingOrder"}}
    record["strokes"] = []
    for stroke in glyph["strokes"]:
        shape = by_shape[stroke["shapeId"]]
        record["strokes"].append({**stroke, "geometryClass": shape["geometryClass"], "commands": shape["commands"]})
    return record


def prepare_glyph_files(glyphs, original_records):
    for glyph, original in zip(glyphs, original_records):
        number = str(glyph["id"])
        directory = GLYPHS / number
        original_path = safe(directory / f"{number}-orig.json")
        standard_path = safe(directory / f"{number}.json")
        original_path.parent.mkdir(parents=True, exist_ok=True)
        original_path.write_text(json_text(original), encoding="utf-8")
        if standard_path.exists():
            continue
        record = {key: glyph[key] for key in ("id", "character", "width", "height", "strokeCount", "writingOrder")}
        record["strokes"] = []
        for stroke in glyph["strokes"]:
            placement = {**stroke["standard"]}
            if placement["status"] == "shared":
                del placement["family"]
            record["strokes"].append({"sourceStrokeId": stroke["sourceStrokeId"], **placement})
        standard_path.write_text(json_text(record), encoding="utf-8")


def load_glyph(expected_original, templates):
    number = str(expected_original["id"])
    directory = GLYPHS / number
    original_path = directory / f"{number}-orig.json"
    has_original = safe(original_path).exists()
    if has_original and read_json(original_path) != expected_original:
        raise ValueError(f"{number}-orig.json 的原笔画记录与来源不一致")
    record = read_json(directory / f"{number}.json")
    if any(record[key] != expected_original[key] for key in ("id", "character", "width", "height", "strokeCount")):
        raise ValueError(f"{number}.json 的字形信息与原笔画记录不一致")
    placements = {stroke["sourceStrokeId"]: stroke for stroke in record["strokes"]}
    source_ids = {stroke["sourceStrokeId"] for stroke in expected_original["strokes"]}
    if len(placements) != len(record["strokes"]) or placements.keys() != source_ids:
        raise ValueError(f"{number}.json 的笔段编号与原笔画记录不一致")
    glyph = {**record, "source": expected_original["source"], "strokes": []}
    for source in expected_original["strokes"]:
        stroke_id = source["sourceStrokeId"]
        standard = {key: value for key, value in placements[stroke_id].items()
                    if key not in {"sourceStrokeId", "pendingReview"}}
        if standard["status"] == "shared":
            keys = ("anchorX", "anchorY", "scaleX", "scaleY", "rotationDeg")
            if standard.get("templateId") not in templates or any(
                type(standard.get(key)) not in {int, float} or not math.isfinite(standard[key]) for key in keys
            ):
                raise ValueError(f"{number}.json 的 {stroke_id} 原型编号或放置参数无效")
            if "slantControls" in standard:
                controls = standard["slantControls"]
                if (standard["templateId"] not in {"B03", "B04"} or not isinstance(controls, list) or len(controls) != 2
                        or any(type(value) not in {int, float} for value in controls)
                        or not 0 <= controls[0] <= controls[1] <= 1):
                    raise ValueError(f"{number}.json 的 {stroke_id} 斜笔弧度参数无效")
            if "cornerRadius" in standard and (
                "corner" not in templates[standard["templateId"]] or not valid_fold_radius(standard["cornerRadius"])
            ):
                raise ValueError(f"{number}.json 的 {stroke_id} 折笔圆角比例无效")
            template = templates[standard["templateId"]]
            if "foldJoint" in standard:
                joint = standard["foldJoint"]
                if ("corner" not in template or not isinstance(joint, list) or len(joint) != 4
                        or any(type(n) not in {int, float} or not math.isfinite(n) for n in joint)):
                    raise ValueError(f"{number}.json 的 {stroke_id} 折笔转角位置无效")
                angle = fold_angle(fold_points(record, standard, template))
                if not FOLD_ANGLE_RANGE[0] - 0.02 <= angle <= FOLD_ANGLE_RANGE[1] + 0.02:
                    raise ValueError(f"{number}.json 的 {stroke_id} 折笔夹角超出范围")
            if "lineBend" in standard:
                bend = standard["lineBend"]
                if (not is_line_template(template) or "slantControls" in standard or not isinstance(bend, list)
                        or len(bend) != 2 or any(type(x) not in {int, float} or not -LINE_BEND_LIMIT <= x <= LINE_BEND_LIMIT for x in bend)):
                    raise ValueError(f"{number}.json 的 {stroke_id} 笔身弧度参数无效")
            if "curveHandleScale" in standard:
                factor = standard["curveHandleScale"]
                if (is_line_template(template) or "corner" in template or type(factor) not in {int, float}
                        or not CURVE_HANDLE_RANGE[0] <= factor <= CURVE_HANDLE_RANGE[1]):
                    raise ValueError(f"{number}.json 的 {stroke_id} 弧形控制点比例无效")
            standard["family"] = template["label"]
            standard = preview_placement(record, standard, template)
        else:
            if (standard["status"] != "pending"
                    or {"templateId", "slantControls", "cornerRadius", "foldJoint", "lineBend", "curveHandleScale"}.intersection(standard)
                    or standard.get("family") not in PENDING_FAMILIES):
                raise ValueError(f"{number}.json 的 {stroke_id} 待核记录无效")
            if not has_original:
                raise ValueError(f"{number}.json 的 {stroke_id} 待核，仍需 {number}-orig.json")
        stroke = {"sourceStrokeId": stroke_id}
        if has_original:
            stroke.update({key: value for key, value in source.items() if key not in {"geometryClass", "commands"}})
        glyph["strokes"].append({**stroke, "standard": standard})
    return glyph


def collect_samples(glyphs, templates):
    variants = {template["id"]: {} for template in templates}
    pending = {family: [] for family in PENDING_FAMILIES}
    for glyph in glyphs:
        for stroke in glyph["strokes"]:
            standard = stroke["standard"]
            entry = {"glyphId": glyph["id"], "character": glyph["character"],
                     "sourceStrokeId": stroke["sourceStrokeId"]}
            if standard["status"] == "shared":
                variants[standard["templateId"]].setdefault(stroke.get("shapeId"), []).append(entry)
            else:
                pending[standard["family"]].append({**entry, "shapeId": stroke["shapeId"]})
    return variants, pending


def pending_records(pending, templates):
    previous = {}
    marks = {}
    for family in pending:
        path = REVIEW / f"{family}.json"
        if not safe(path).is_file():
            continue
        previous[family] = read_json(path)
        for entry in previous[family]["strokes"]:
            key = (entry["glyphId"], entry["sourceStrokeId"])
            if key in marks:
                raise ValueError(f"待整理笔段重复：{key}")
            marks[key] = {"suggestedTemplateId": entry.get("suggestedTemplateId"), "note": entry.get("note", ""),
                          "draftClass": entry.get("draftClass", ""), "draftBasis": entry.get("draftBasis", ""),
                          "draftConfidence": entry.get("draftConfidence", ""),
                          "draftSourceClass": entry.get("draftSourceClass", "")}
    records = []
    for family, entries in pending.items():
        record = {**previous.get(family, {}), "label": family, "strokes": []}
        for entry in entries:
            key = (entry["glyphId"], entry["sourceStrokeId"])
            mark = marks.get(key, {"suggestedTemplateId": None, "note": ""})
            suggestion = mark["suggestedTemplateId"]
            if (suggestion is not None and suggestion not in templates) or not isinstance(mark["note"], str):
                raise ValueError(f"待整理笔段 {key} 的建议编号或备注无效")
            if any(not isinstance(mark[field], str) or not mark[field] for field in
                   ("draftClass", "draftBasis", "draftConfidence", "draftSourceClass")):
                raise ValueError(f"待整理笔段 {key} 的初分记录不完整")
            record["strokes"].append({**entry, **mark})
        records.append(record)
    return records


def emit(relative, content, check):
    path = safe(relative)
    if check and (not path.is_file() or path.read_text(encoding="utf-8") != content):
        raise ValueError(f"{relative} 需要重新生成")
    if not check:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")


def generate(*, check=False, prepare_glyphs=False):
    glyphs, shapes, originals = extract()
    if [g["id"] for g in glyphs] != list(PILOT_IDS):
        raise ValueError("The pilot must contain exactly IDs 1–100 in order")
    templates = read_json(STROKES / "标准笔画.json")["strokes"]
    by_template = {template["id"]: template for template in templates}
    if len(by_template) != len(templates) or any(not re.fullmatch(r"B[0-9]{2,}", number) for number in by_template):
        raise ValueError("标准笔画须使用唯一的 B 编号")
    by_shape = {shape["id"]: shape for shape in shapes}
    original_records = [original_record(glyph, by_shape) for glyph in glyphs]
    if prepare_glyphs:
        standardize(glyphs, shapes, originals)
        verify_standard(glyphs, templates, originals)
        prepare_glyph_files(glyphs, original_records)
    error = verify(glyphs, shapes, originals)
    glyphs = [load_glyph(record, by_template) for record in original_records]
    shape_counts = Counter(s["shapeId"] for g in glyphs for s in g["strokes"] if "shapeId" in s)
    shapes = [{**shape, "occurrences": shape_counts[shape["id"]]} for shape in shapes if shape["id"] in shape_counts]
    glyph_data = {"schemaVersion": "draft-4", "origin": "bottom-left", "axes": {"x":"right", "y":"up"},
                  "classificationPilot": {"status":"candidate", "axisToleranceDeg":AXIS_TOLERANCE_DEG,
                                          "reviewBandDeg":REVIEW_BAND_DEG,
                                          "boxMaxRadius":BOX_MAX_RADIUS, "boxMaxError":BOX_MAX_ERROR,
                                          "roundMinRadius":ROUND_MIN_RADIUS, "roundMaxError":ROUND_MAX_ERROR,
                                          "edgeMaxDeviation":EDGE_MAX_DEVIATION},
                  "foldRadiusRange": [FOLD_RADIUS_MIN, FOLD_RADIUS_MAX], "foldAngleRange": FOLD_ANGLE_RANGE,
                  "units": "proportion-of-canvas", "summary": statistics(glyphs,shapes,templates), "glyphs": glyphs}
    variants, pending = collect_samples(glyphs, templates)
    review = pending_records(pending, by_template)
    stroke_data = {"shapes": shapes, "standards": templates, "pending": review}
    preview = safe(PREVIEW).read_text(encoding="utf-8")
    payload = json.dumps([glyph_data,stroke_data],ensure_ascii=False,separators=(",",":")).replace("<","\\u003c")
    pattern = r'(<script id="analysisData" type="application/json">).*?(</script>)'
    preview, count = re.subn(pattern, lambda match: match[1] + payload + match[2], preview, flags=re.S)
    if count != 1:
        raise ValueError("预览.html 应有一个内嵌数据区")
    if shape_counts or safe(INDEX).is_dir():
        for template in templates:
            number = template["id"]
            instances = variants[number]
            index = {"id": number, "label": template["label"], "variants": [
                {"shapeId": shape, "strokes": entries} for shape, entries in instances.items() if shape is not None
            ]}
            if None in instances:
                index["withoutOriginal"] = instances[None]
            emit(INDEX / f"{number}.json", json_text(index), check)
    if any(pending.values()) or safe(REVIEW).is_dir():
        for record in review:
            emit(REVIEW / f'{record["label"]}.json', json_text(record), check)
    emit(PREVIEW, preview, check)
    return {**glyph_data["summary"],"maxSourceCoordinateError":error}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--check", action="store_true", help="只核对逐字记录和预览。")
    mode.add_argument("--prepare-glyphs", action="store_true", help="更新原笔画记录，只补建缺失的标准化 JSON。")
    args = parser.parse_args()
    summary = generate(check=args.check, prepare_glyphs=args.prepare_glyphs)
    print(json.dumps(summary,ensure_ascii=False,indent=2))


if __name__ == "__main__":
    main()
