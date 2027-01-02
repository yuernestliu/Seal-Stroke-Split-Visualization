"""用六种基础画法初始化标准笔画表。"""

import argparse
import json
from pathlib import Path


# 原型的起笔点同时是放置时使用的锚点。
CIRCLE = [
    ("M", 0, 0),
    ("C", 0, 0.276142, 0.223858, 0.5, 0.5, 0.5),
    ("C", 0.776142, 0.5, 1, 0.276142, 1, 0),
    ("C", 1, -0.276142, 0.776142, -0.5, 0.5, -0.5),
    ("C", 0.223858, -0.5, 0, -0.276142, 0, 0),
]
# 四个半径为 0.24 的圆角用三次曲线近似，与相邻直边相切。
SQUARE = [
    ("M", 0, 0), ("L", 0, 0.26), ("C", 0, 0.39254834, 0.10745166, 0.5, 0.24, 0.5),
    ("L", 0.76, 0.5), ("C", 0.89254834, 0.5, 1, 0.39254834, 1, 0.26), ("L", 1, -0.26),
    ("C", 1, -0.39254834, 0.89254834, -0.5, 0.76, -0.5), ("L", 0.24, -0.5),
    ("C", 0.10745166, -0.5, 0, -0.39254834, 0, -0.26), ("L", 0, 0),
]
TEMPLATES = [
    ("B01", "横线", "从左端向右画一条直线，以左端为锚点。", [("M", 0, 0), ("L", 1, 0)]),
    ("B02", "竖线", "从上端向下画一条直线，以上端为锚点。", [("M", 0, 0), ("L", 0, -1)]),
    ("B03", "左斜线", "从上端向左下画一条直线，以上端为锚点。", [("M", 0, 0), ("L", -1, -1)]),
    ("B04", "右斜线", "从上端向右下画一条直线，以上端为锚点。", [("M", 0, 0), ("L", 1, -1)]),
    ("B05", "圆圈", "从左侧中点起笔，用四段曲线围成一圈，以起笔点为锚点。", CIRCLE),
    ("B06", "方块", "从左侧中点起笔，沿四段直边和四个圆角围成方框，以起笔点为锚点。", SQUARE),
]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="核对六种基础画法。")
    args = parser.parse_args()
    output = Path(__file__).absolute().parents[1] / "标准笔画.json"
    for part in (*reversed(output.parents), output):
        if part.name.startswith("_FORBIDDEN_") or part.is_symlink():
            raise ValueError("原型表路径超出允许范围")
    library = {
        "schemaVersion": "draft-6",
        "strokes": [
            {"id": number, "label": label, "description": description, "commands": commands}
            for number, label, description, commands in TEMPLATES
        ],
    }
    content = json.dumps(library, ensure_ascii=False, indent=2) + "\n"
    if args.check:
        existing = {stroke["id"]: stroke for stroke in json.loads(output.read_text(encoding="utf-8"))["strokes"]}
        if any(existing.get(stroke["id"]) != stroke for stroke in json.loads(content)["strokes"]):
            raise ValueError("标准笔画.json 的基础画法与初始化程序不一致")
    else:
        with output.open("x", encoding="utf-8") as file:
            file.write(content)


if __name__ == "__main__":
    main()
