"""Extract and verify the first 100 standard glyphs from the 167-outline batch."""

import argparse
from collections import Counter
from fractions import Fraction
import json
import math
from pathlib import Path
import re
from xml.etree import ElementTree as ET


ROOT = Path(__file__).absolute().parents[2]
STANDARD = Path("1-标准字库")
ANALYSIS = Path("2-结构分析")
BATCH = Path("字库/处理结果-current-167")
PILOT_IDS = range(1,101)
AXIS_TOLERANCE_DEG = 10
REVIEW_BAND_DEG = 2
SAMPLES = 33
LOOP_FIT_MARGIN = 0.02
LOOP_FIT_MAX_ERROR = 0.12
CIRCLE = [
    ("M",0,0),("C",0,0.276142,0.223858,0.5,0.5,0.5),
    ("C",0.776142,0.5,1,0.276142,1,0),
    ("C",1,-0.276142,0.776142,-0.5,0.5,-0.5),
    ("C",0.223858,-0.5,0,-0.276142,0,0),
]
SQUARE = [
    ("M",0,0),("L",0,0.38),("Q",0,0.5,0.12,0.5),
    ("L",0.88,0.5),("Q",1,0.5,1,0.38),("L",1,-0.38),
    ("Q",1,-0.5,0.88,-0.5),("L",0.12,-0.5),("Q",0,-0.5,0,-0.38),("L",0,0),
]
TEMPLATES = [
    ("N01","横线",[("M",0,0),("L",1,0)]),
    ("N02","竖线",[("M",0,0),("L",0,-1)]),
    ("N03","左斜线",[("M",0,0),("L",-1,-1)]),
    ("N04","右斜线",[("M",0,0),("L",1,-1)]),
    ("N05","圆圈",CIRCLE),
    ("N06","方块",SQUARE),
]
SVG = "{http://www.w3.org/2000/svg}"
TOKEN = re.compile(r"[MLQ]|[-+]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][-+]?[0-9]+)?")
ARITY = {"M": 2, "L": 2, "Q": 4}


def safe(relative):
    path = Path(relative)
    if path.is_absolute() or any(p == ".." or p.startswith("_FORBIDDEN_") for p in path.parts):
        raise ValueError("Path outside permitted scope")
    result = ROOT
    for part in path.parts:
        result /= part
        if result.is_symlink():
            raise ValueError("Symbolic link outside permitted scope")
    return result


def read_json(relative):
    return json.loads(safe(relative).read_text(encoding="utf-8"))


def read_svg(relative):
    root = ET.parse(safe(relative)).getroot()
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
        return place_stroke("N01","横线",start,(math.dist(start,end),0),angle,glyph)
    start,end = sorted((points[0],points[-1]),key=lambda point:-point[1])
    dx,dy = end[0]-start[0],end[1]-start[1]
    if family == "竖":
        angle = math.atan2(dx,-dy)
        return place_stroke("N02","竖线",start,(0,math.dist(start,end)),angle,glyph)
    template,family = ("N03","左斜线") if dx < 0 else ("N04","右斜线")
    return place_stroke(template,family,start,(abs(dx),abs(dy)),0,glyph)


def place_loop(points, glyph):
    xs,ys = zip(*points)
    left,bottom = min(xs),min(ys)
    width,height = max(xs)-left,max(ys)-bottom
    if not width or not height:
        return {"status":"pending","family":"闭环待判"}
    scaled = resample([(2*(x-left)/width-1,2*(y-bottom)/height-1) for x,y in points])
    circle = math.sqrt(sum((math.hypot(x,y)-1)**2 for x,y in scaled)/len(scaled))
    square = math.sqrt(sum((max(abs(x),abs(y))-1)**2 for x,y in scaled)/len(scaled))
    if abs(circle-square) < LOOP_FIT_MARGIN or min(circle,square) > LOOP_FIT_MAX_ERROR:
        return {"status":"pending","family":"闭环待判"}
    template,family = ("N05","圆圈") if circle < square else ("N06","方块")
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
    occurrences = Counter(stroke["standard"].get("templateId") for glyph in glyphs for stroke in glyph["strokes"])
    return [{"id":id,"label":name,"commands":commands,"occurrences":occurrences[id]}
            for id,name,commands in TEMPLATES]


def extract():
    source_index = safe(STANDARD / "编号索引.js").read_text(encoding="utf-8")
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
            "original": (STANDARD / key / "原图.png").as_posix(),
            "originalViewBoxOrigin": [rounded(vx),rounded(vy)],
        }
        if not safe(source["original"]).is_file():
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
    occurrences = Counter()
    for glyph in glyphs:
        (vx,vy,_,height), groups = originals[glyph["id"]]
        for stroke in glyph["strokes"]:
            placement = stroke["standard"]
            if placement["status"] == "pending":
                if "templateId" in placement:
                    raise ValueError("A pending stroke cannot cite a shared template")
                continue
            template = by_id[placement["templateId"]]
            occurrences[template["id"]] += 1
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
    if any(occurrences[t["id"]] != t["occurrences"] for t in templates):
        raise ValueError("Shared template counts do not match the standardized placements")


def statistics(glyphs,shapes,templates):
    distribution = Counter(g["strokeCount"] for g in glyphs)
    geometry = Counter()
    candidates = Counter()
    borderline = 0
    shared_families = Counter()
    pending_families = Counter()
    for glyph in glyphs:
        for stroke in glyph["strokes"]:
            candidate = stroke["classificationCandidate"]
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


def emit(filename, content, check):
    path = safe(ANALYSIS / filename)
    if check:
        if path.read_text(encoding="utf-8") != content:
            raise ValueError(f"Outdated generated file: {filename}")
    else:
        path.write_text(content, encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Check existing outputs without changing files.")
    args = parser.parse_args()
    glyphs, shapes, originals = extract()
    if [g["id"] for g in glyphs] != list(PILOT_IDS):
        raise ValueError("The pilot must contain exactly IDs 1–100 in order")
    templates = standardize(glyphs,shapes,originals)
    glyph_data = {"schemaVersion": "draft-4", "origin": "bottom-left", "axes": {"x":"right", "y":"up"},
                  "classificationPilot": {"status":"candidate", "axisToleranceDeg":AXIS_TOLERANCE_DEG,
                                          "reviewBandDeg":REVIEW_BAND_DEG,"loopFitMargin":LOOP_FIT_MARGIN,
                                          "loopFitMaxError":LOOP_FIT_MAX_ERROR},
                  "units": "proportion-of-canvas", "summary": statistics(glyphs,shapes,templates), "glyphs": glyphs}
    stroke_data = {"schemaVersion": "draft-3", "commands": "M L Q C, absolute; multiple M denote separate subpaths.",
                   "deduplication": "identical normalized command sequence; translation and independent positive axis scaling",
                   "shapes": shapes,"sharedTemplates":templates}
    texts = [json.dumps(data,ensure_ascii=False,indent=2) + "\n" for data in (glyph_data,stroke_data)]
    exported_glyphs, exported_strokes = (json.loads(t) for t in texts)
    error = verify(exported_glyphs["glyphs"],exported_strokes["shapes"],originals)
    verify_standard(exported_glyphs["glyphs"],exported_strokes["sharedTemplates"],originals)
    emit("逐字结构.json",texts[0],args.check)
    emit("笔画原型.json",texts[1],args.check)
    preview = safe(ANALYSIS / "工具/预览模板.html").read_text(encoding="utf-8")
    payload = json.dumps([glyph_data,stroke_data],ensure_ascii=False,separators=(",",":")).replace("<","\\u003c")
    if preview.count("{{ANALYSIS_DATA}}") != 1:
        raise ValueError("The preview template must have one data placeholder")
    emit("预览.html",preview.replace("{{ANALYSIS_DATA}}",payload),args.check)
    print(json.dumps({**glyph_data["summary"],"maxSourceCoordinateError":error},ensure_ascii=False,indent=2))


if __name__ == "__main__":
    main()
