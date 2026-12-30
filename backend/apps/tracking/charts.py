"""Line and column charts as plain numbers; the template draws them as SVG."""

import math

WIDTH, HEIGHT = 560, 150
LEFT, RIGHT, TOP, BOTTOM = 6, 554, 10, 126


def _nice(top: float, step_base: int = 10) -> float:
    """The next round number at or above `top`: 1, 2, 2.5 or 5 times a power of ten."""
    if top <= 0:
        return 1
    power = 10 ** math.floor(math.log10(top))
    return next(m * power for m in (1, 2, 2.5, 5, 10) if m * power >= top)


def chart(title: str, points: list[tuple], show, kind: str = "line", top: float | None = None):
    """`points` are (label, value); `show` turns a value into text. None until there are two."""
    points = [(label, value) for label, value in points if value is not None]
    if len(points) < 2:
        return None
    high = top or _nice(max(value for _, value in points))
    width = RIGHT - LEFT
    slot = width / len(points)
    marks = []
    for i, (label, value) in enumerate(points):
        x = LEFT + slot * (i + 0.5) if kind == "bar" else LEFT + width * i / (len(points) - 1)
        y = BOTTOM - (BOTTOM - TOP) * min(value / high, 1)
        marks.append(
            {
                "x": round(x, 1),
                "y": round(y, 1),
                "h": round(BOTTOM - y, 1),
                "label": label,
                "text": show(value),
            }
        )
    bar = min(24, max(2, slot - 2))
    for m in marks:
        m["left"] = round(m["x"] - bar / 2, 1)
    line = " ".join(f"{m['x']},{m['y']}" for m in marks)
    return {
        "title": title,
        "kind": kind,
        "marks": marks,
        "bar": round(bar, 1),
        "line": line,
        "area": f"{marks[0]['x']},{BOTTOM} {line} {marks[-1]['x']},{BOTTOM}",
        "top": show(high),
        "last": marks[-1],
        # Columns are amounts per day, so their total says more than the last one.
        "headline": show(sum(v for _, v in points)) if kind == "bar" else marks[-1]["text"],
        "first": marks[0],
        "view": f"0 0 {WIDTH} {HEIGHT}",
        "hover": [[m["x"], m["y"], m["label"], m["text"]] for m in marks],
    }
