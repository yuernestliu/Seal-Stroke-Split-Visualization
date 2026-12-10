"""用原中心线、端点和相邻笔段的近接点校对字内放置。"""

import math

import 生成结构 as structure


def nearby_contacts(paths_by_id):
    segments = {sid: [segment for path in paths for segment in structure.path_segments(path)]
                for sid, paths in paths_by_id.items()}
    contacts = {sid: {} for sid in paths_by_id}
    for sid, paths in paths_by_id.items():
        for path in paths:
            if math.dist(path[0], path[-1]) < 0.5:
                continue
            for endpoint in (path[0], path[-1]):
                for other, outline in segments.items():
                    if other == sid:
                        continue
                    near, distance = structure.nearest_on_path(endpoint, outline)
                    if distance <= 1.25**2:
                        for key, point in ((sid, endpoint), (other, near)):
                            contacts[key][tuple(round(coord*2) for coord in point)] = point
    return {sid: list(points.values()) for sid, points in contacts.items()}


class PlacementReference:
    def __init__(self, paths, contacts, template):
        self.samples = [point for path in paths for point in structure.resample(path)]
        self.contacts = contacts
        self.ends = ()
        if len(paths) == 1 and math.dist(paths[0][0], paths[0][-1]) > 1:
            start, end = template["commands"][0][-2:], template["commands"][-1][-2:]
            if start != end:
                self.ends = paths[0][0], paths[0][-1]

    def align_ends(self, start, end):
        a, b = self.ends
        forward = math.dist(start, a)**2 + math.dist(end, b)**2
        backward = math.dist(start, b)**2 + math.dist(end, a)**2
        return (a, b) if forward <= backward else (b, a)

    def errors(self, model):
        segments = structure.path_segments(model)
        shape = sum(structure.distance_to_path_sq(p, segments) for p in self.samples)/len(self.samples)
        touch = sum(structure.distance_to_path_sq(p, segments) for p in self.contacts)/max(1, len(self.contacts))
        ends = 0
        if self.ends:
            a, b = self.align_ends(model[0], model[-1])
            ends = (math.dist(a, model[0])**2 + math.dist(b, model[-1])**2)/2
        return tuple(math.sqrt(value) for value in (shape, ends, touch))

    def score(self, model):
        shape, ends, touch = self.errors(model)
        return shape + 0.45*ends + 0.65*touch

    def pairs(self, model):
        segments = structure.path_segments(model)
        pairs = [(structure.nearest_on_path(p, segments)[0], p, 1) for p in self.samples]
        pairs.extend((structure.nearest_on_path(p, segments)[0], p, 7) for p in self.contacts)
        if self.ends:
            ends = self.align_ends(model[0], model[-1])
            pairs.extend((start, target, 10) for start, target in zip((model[0], model[-1]), ends))
        return pairs


def register_placement(glyph, placement, template, reference):
    original = structure.sample_path(structure.fitted_path(glyph, placement, template))
    old_error = reference.score(original)
    if old_error < 0.22:
        return placement
    pairs = reference.pairs(original)
    total = sum(weight for _, _, weight in pairs)
    offsets, factors = [], []
    for axis, size, field in zip((0, 1), (glyph["width"], glyph["height"]), ("anchorX", "anchorY")):
        centre = sum(a[axis]*w for a, _, w in pairs)/total
        target = sum(b[axis]*w for _, b, w in pairs)/total
        variation = sum(w*(a[axis] - centre)**2 for a, _, w in pairs)
        slope = (sum(w*(a[axis] - centre)*(b[axis] - target) for a, b, w in pairs)/variation
                 if variation > total else 1)
        factor = min(1.14, max(0.86, slope))
        shift = min(2.8, max(-2.8, target - centre))
        offsets.append((shift + (placement[field]*size - centre)*(factor - 1))/size)
        factors.append(factor)

    old_shape, old_ends, old_touch = reference.errors(original)
    best = placement
    for amount in (1, 0.6, 0.3):
        candidate = {**placement,
                     "anchorX": structure.rounded(placement["anchorX"] + amount*offsets[0]),
                     "anchorY": structure.rounded(placement["anchorY"] + amount*offsets[1]),
                     "scaleX": structure.rounded(placement["scaleX"] * (1 + amount*(factors[0] - 1))),
                     "scaleY": structure.rounded(placement["scaleY"] * (1 + amount*(factors[1] - 1)))}
        model = structure.sample_path(structure.fitted_path(glyph, candidate, template))
        shape, ends, touch = reference.errors(model)
        score = shape + 0.45*ends + 0.65*touch
        if score <= old_error - 0.055 and shape <= old_shape + 0.12 and ends <= old_ends + 0.30 and touch <= old_touch + 0.16:
            best, old_error = candidate, score
    return best


def observed_joint(samples, start, end, nominal, arm_fraction):
    a, b = math.dist(start, nominal), math.dist(end, nominal)
    steps = len(samples) - 1
    first = max(1, round(steps*arm_fraction*a/(a+b)))
    last = max(1, round(steps*arm_fraction*b/(a+b)))
    ax, ay = samples[first][0] - start[0], samples[first][1] - start[1]
    bx, by = samples[-1-last][0] - end[0], samples[-1-last][1] - end[1]
    determinant = ax*by - ay*bx
    if abs(determinant) < 1e-6:
        return nominal
    dx, dy = end[0] - start[0], end[1] - start[1]
    distance = (dx*by - dy*bx)/determinant
    crossing = (dx*ay - dy*ax)/determinant
    joint = start[0] + distance*ax, start[1] + distance*ay
    if distance <= 0 or crossing <= 0 or math.dist(joint, nominal) > 0.42 * math.dist(start, end):
        return nominal
    points = start, joint, end
    angle = structure.fold_angle(points)
    limit = min(structure.FOLD_ANGLE_RANGE[1], max(structure.FOLD_ANGLE_RANGE[0], angle))
    return structure.change_fold_angle(points, limit)[1] if abs(angle - limit) > 0.01 else joint


def fit_fold(glyph, placement, template, reference, *, keep_ends=False):
    start, joint, end = structure.fold_points(glyph, placement, template)
    radius = placement.get("cornerRadius", template["corner"]["radius"])
    if not reference.ends:
        return {**placement, "cornerRadius": radius}
    a, b = reference.align_ends(start, end)
    orient_x, orient_y = end[0] - start[0], end[1] - start[1]
    if orient_x*(b[0] - a[0]) <= 0 or orient_y*(b[1] - a[1]) <= 0:
        return {**placement, "cornerRadius": radius}
    samples = reference.samples if reference.samples[0] == a else reference.samples[::-1]
    if keep_ends:
        a, b = start, end
    corner_x = template["corner"]["point"][0]
    nominal = (a[0], b[1]) if corner_x == 0 else (b[0], a[1])
    radii = sorted({radius, structure.FOLD_RADIUS_MAX, *(n/100 for n in range(6, 41, 4))})
    best = {**placement, "cornerRadius": radius}
    original = structure.sample_path(structure.fitted_path(glyph, best, template))
    old_shape, old_ends, old_touch = reference.errors(original)
    span = math.dist(a, b)
    dx, dy = b[0] - a[0], b[1] - a[1]
    nominal_side = dx*(nominal[1] - a[1]) - dy*(nominal[0] - a[0])
    turn = [point for point in samples if math.dist(point, nominal) <= 0.35*span]

    def turn_error(model):
        if not turn:
            return 0.0
        segments = structure.path_segments(model)
        return math.sqrt(sum(structure.distance_to_path_sq(p, segments) for p in turn)/len(turn))

    best_score = old_shape + 0.45*old_ends + 0.65*old_touch + 0.35*turn_error(original)
    joints = {nominal, joint} if keep_ends else {nominal}
    for arm_fraction in (0.42, 0.60, 0.76):
        detected = observed_joint(samples, a, b, nominal, arm_fraction)
        joints.update(tuple(x + amount*(y - x) for x, y in zip(nominal, detected)) for amount in (0.5, 1))

    def try_joint(corner, candidates):
        nonlocal best, best_score
        points = a, corner, b
        angle = structure.fold_angle(points)
        if not structure.FOLD_ANGLE_RANGE[0] - 0.01 <= angle <= structure.FOLD_ANGLE_RANGE[1] + 0.01:
            return
        if (dx*(corner[1] - a[1]) - dy*(corner[0] - a[0]))*nominal_side <= 0:
            return
        for proposed in candidates:
            model = structure.sample_path(structure.angled_fold_path(points, proposed))
            shape, ends, touch = reference.errors(model)
            score = shape + 0.45*ends + 0.65*touch + 0.35*turn_error(model)
            if score + 0.02 < best_score and shape <= old_shape + 0.10 and touch <= old_touch + 0.12:
                best_score = score
                best = structure.place_fold_points(glyph, {**placement, "cornerRadius": proposed}, points)
    for corner in sorted(joints):
        try_joint(corner, radii)
    if "foldJoint" in best:
        _, corner, _ = structure.fold_points(glyph, best, template)
        radius = best["cornerRadius"]
        nearby = [n/100 for n in range(round(100*radius) - 3, round(100*radius) + 4)
                  if structure.valid_fold_radius(n/100)]
        try_joint(corner, nearby)
    return best


def adjust_fold_bend(glyph, placement, template, amount):
    if amount == 0:
        return placement
    points = structure.fold_points(glyph, placement, template)
    if math.dist(points[0], points[-1]) < 1e-8:
        raise ValueError("这笔的两端重合，请先检查笔形归类。")
    angle = structure.fold_angle(points)
    radius = placement.get("cornerRadius", template["corner"]["radius"])
    end_radius = structure.FOLD_RADIUS_MAX if amount > 0 else structure.FOLD_RADIUS_MIN
    end_angle = structure.FOLD_ANGLE_RANGE[1] if amount > 0 else structure.FOLD_ANGLE_RANGE[0]
    fraction = abs(amount)/100
    adjusted_angle = angle + fraction*(end_angle - angle)
    adjusted_radius = radius + fraction*(end_radius - radius)
    fitted = structure.place_fold_points(glyph, placement, structure.change_fold_angle(points, adjusted_angle))
    return {**fitted, "cornerRadius": structure.rounded(adjusted_radius)}
