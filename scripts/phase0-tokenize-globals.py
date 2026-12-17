#!/usr/bin/env python3
"""Re-tokenize from main with EXACT colour preservation; collapse fs/radius only."""
from __future__ import annotations

import re
from collections import OrderedDict
from pathlib import Path

src = Path("/tmp/globals-main.css").read_text()


def split_root(content: str):
    m = re.search(r":root\s*\{", content)
    start = m.end() - 1
    depth = 0
    for i, c in enumerate(content[start:], start):
        if c == "{":
            depth += 1
        elif c == "}":
            depth -= 1
            if depth == 0:
                return content[: m.start()], content[m.start() : i + 1], content[i + 1 :]
    raise SystemExit("no root")


prefix, old_root, rest = split_root(src)

hexes = sorted(set(h.lower() for h in re.findall(r"#[0-9a-fA-F]{3,8}\b", rest)))
rgbas = sorted(set(re.findall(r"rgba?\([^)]+\)", rest)))
root_hexes = set(h.lower() for h in re.findall(r"#[0-9a-fA-F]{3,8}\b", old_root))
root_rgbas = set(re.findall(r"rgba?\([^)]+\)", old_root))


def expand3(h: str) -> str:
    if len(h) == 4:
        return "#" + "".join(c * 2 for c in h[1:])
    return h


def norm(v: str) -> str:
    return re.sub(r"\s+", "", v).lower()


SHARED = OrderedDict(
    [
        ("bg", "#eef3f0"),
        ("surface", "rgba(255, 255, 255, 0.72)"),
        ("surface-sunk", "#d5e3dc"),
        ("sidebar-bg", "rgba(255, 255, 255, 0.55)"),
        ("sidebar-ink", "#0c1f1c"),
        ("sidebar-ink-muted", "#2a403a"),
        ("sidebar-active-bg", "rgba(12, 31, 28, 0.07)"),
        ("line", "rgba(12, 31, 28, 0.12)"),
        ("line-strong", "rgba(12, 31, 28, 0.22)"),
        ("ink", "#0c1f1c"),
        ("ink-muted", "#2a403a"),
        ("ink-faint", "rgba(42, 64, 58, 0.58)"),
        ("link", "#1f7a68"),
        ("primary-bg", "#0c1f1c"),
        ("primary-ink", "#d6ff3f"),
        ("focus", "#1f7a68"),
        ("success-bg", "#e6f3ea"),
        ("success-ink", "#1f5a38"),
        ("info-bg", "#dce8ff"),
        ("info-ink", "#1d3f7a"),
        ("warn-bg", "#ffe7b8"),
        ("warn-ink", "#7a4a00"),
        ("danger-bg", "#f0e0de"),
        ("danger-ink", "#7a1f16"),
        ("neutral-bg", "#e4e7e5"),
        ("neutral-ink", "#4a5551"),
        ("tech-1", "#1f7a68"),
        ("tech-2", "#c45c26"),
        ("tech-3", "#2f5d9f"),
        ("tech-4", "#7a4a00"),
        ("tech-5", "#5b3d8f"),
        ("tech-6", "#0f5c4c"),
        ("tech-unassigned", "#94a3b8"),
    ]
)

EXISTING = OrderedDict(
    [
        ("mist-deep", "#d5e3dc"),
        ("panel-strong", "rgba(255, 255, 255, 0.9)"),
        ("accent", "#d6ff3f"),
        ("accent-ink", "#10241c"),
        ("teal-soft", "#b7e4d6"),
        ("warn", "#c45c26"),
        ("white", "#ffffff"),
        ("black", "#000000"),
    ]
)

value_to_token: dict[str, str] = {}
for k, v in SHARED.items():
    value_to_token[norm(v)] = k
for k, v in EXISTING.items():
    value_to_token.setdefault(norm(v), k)

# Prefer semantic names for exact matches already covered
value_to_token[norm("#fff")] = "white"
value_to_token[norm("#ffffff")] = "white"
value_to_token[norm("#000")] = "black"
value_to_token[norm("#000000")] = "black"

unique_hex = sorted({expand3(h) for h in hexes} | {expand3(h) for h in root_hexes})
unique_rgba = sorted(set(rgbas) | root_rgbas)

palette: OrderedDict[str, str] = OrderedDict()
n = 0
for h in unique_hex:
    key = norm(h)
    if key in value_to_token:
        continue
    if key == "#111111":
        palette["black-soft"] = "#111111"
        value_to_token[key] = "black-soft"
        value_to_token[norm("#111")] = "black-soft"
        continue
    n += 1
    name = f"c{n}"
    palette[name] = h
    value_to_token[key] = name

for r in unique_rgba:
    key = norm(r)
    if key in value_to_token:
        continue
    n += 1
    name = f"a{n}"
    palette[name] = r
    value_to_token[key] = name

FS_MAP = {
    "0.62rem": "var(--fs-xs)",
    "0.64rem": "var(--fs-xs)",
    "0.65rem": "var(--fs-xs)",
    "0.68rem": "var(--fs-xs)",
    "0.7rem": "var(--fs-xs)",
    "0.72rem": "var(--fs-sm)",
    "0.74rem": "var(--fs-sm)",
    "0.75rem": "var(--fs-sm)",
    "0.78rem": "var(--fs-sm)",
    "0.8rem": "var(--fs-sm)",
    "0.82rem": "var(--fs-sm)",
    "0.84rem": "var(--fs-base)",
    "0.85rem": "var(--fs-base)",
    "0.86em": "var(--fs-base)",
    "0.86rem": "var(--fs-base)",
    "0.88rem": "var(--fs-base)",
    "0.9rem": "var(--fs-base)",
    "0.92rem": "var(--fs-base)",
    "0.95rem": "var(--fs-base)",
    "0.98rem": "var(--fs-base)",
    "1rem": "var(--fs-md)",
    "1.02rem": "var(--fs-md)",
    "1.05rem": "var(--fs-md)",
    "1.1rem": "var(--fs-md)",
    "1.12rem": "var(--fs-md)",
    "1.15rem": "var(--fs-md)",
    "1.18rem": "var(--fs-md)",
    "1.2rem": "var(--fs-lg)",
    "1.25rem": "var(--fs-lg)",
    "1.35rem": "var(--fs-lg)",
    "1.45rem": "var(--fs-lg)",
    "1.55rem": "var(--fs-xl)",
    "1.65rem": "var(--fs-xl)",
    "1.7rem": "var(--fs-xl)",
    "1.8rem": "var(--fs-xl)",
    "2rem": "var(--fs-xl)",
    "clamp(1.35rem, 2.4vw, 1.85rem)": "var(--fs-xl-fluid-6)",
    "clamp(1.45rem, 2.4vw, 1.95rem)": "var(--fs-xl-fluid-3)",
    "clamp(1.45rem, 3vw, 1.9rem)": "var(--fs-xl-fluid-4)",
    "clamp(1.45rem, 3vw, 2rem)": "var(--fs-xl-fluid-5)",
    "clamp(1.55rem, 2.4vw, 2rem)": "var(--fs-xl-fluid)",
    "clamp(1.6rem, 3vw, 2rem)": "var(--fs-xl-fluid-2)",
    "clamp(1.85rem, 3.2vw, 2.55rem)": "var(--fs-2xl)",
    "clamp(1.85rem, 3vw, 2.5rem)": "var(--fs-2xl)",
    "clamp(1.85rem, 5.5vw, 2.6rem)": "var(--fs-2xl)",
    "clamp(2rem, 4vw, 2.75rem)": "var(--fs-2xl)",
    "clamp(2.4rem, 4vw, 3.4rem)": "var(--fs-2xl)",
    "clamp(2.6rem, 8vw, 3.6rem)": "var(--fs-2xl)",
    "clamp(3rem, 7vw, 4.6rem)": "var(--fs-2xl)",
}

# Shared scale kept; every distinct radius maps to an exact token (no visual rounding).
RADIUS_EXACT = OrderedDict(
    [
        ("radius-pill", "999px"),
        ("radius-sm", "0.35rem"),
        ("radius-md", "0.75rem"),
        ("radius-lg", "1.125rem"),
        ("radius-blob-a", "40% 60% 55% 45%"),
        ("radius-blob-b", "55% 45% 40% 60%"),
        ("r-03", "0.3rem"),
        ("r-04", "0.4rem"),
        ("r-045", "0.45rem"),
        ("r-05", "0.5rem"),
        ("r-055", "0.55rem"),
        ("r-065", "0.65rem"),
        ("r-07", "0.7rem"),
        ("r-08", "0.8rem"),
        ("r-085", "0.85rem"),
        ("r-09", "0.9rem"),
        ("r-095", "0.95rem"),
        ("r-1", "1rem"),
        ("r-105", "1.05rem"),
        ("r-115", "1.15rem"),
        ("r-8px", "8px"),
        ("r-10px", "10px"),
        ("r-12px", "12px"),
        ("r-14px", "14px"),
        ("r-16px", "16px"),
        ("r-20px", "20px"),
        ("r-calc-m8", "calc(var(--radius-lg) - 8px)"),
        ("r-calc-m6", "calc(var(--radius-lg) - 6px)"),
        ("r-calc-m4", "calc(var(--radius-lg) - 4px)"),
        ("r-calc-m2", "calc(var(--radius-lg) - 2px)"),
        ("r-calc-p2", "calc(var(--radius-lg) + 2px)"),
        ("r-calc-p4", "calc(var(--radius-lg) + 4px)"),
        ("r-calc-p6", "calc(var(--radius-lg) + 6px)"),
        (
            "r-calc-p2-top",
            "calc(var(--radius-lg) + 2px) calc(var(--radius-lg) + 2px) 0 0",
        ),
    ]
)

RADIUS_MAP = {
    "999px": "var(--radius-pill)",
    "0.35rem": "var(--radius-sm)",
    "0.75rem": "var(--radius-md)",
    "var(--radius)": "var(--radius-lg)",
    "18px": "var(--radius-lg)",
    "40% 60% 55% 45%": "var(--radius-blob-a)",
    "55% 45% 40% 60%": "var(--radius-blob-b)",
    "0.3rem": "var(--r-03)",
    "0.4rem": "var(--r-04)",
    "0.45rem": "var(--r-045)",
    "0.5rem": "var(--r-05)",
    "0.55rem": "var(--r-055)",
    "0.65rem": "var(--r-065)",
    "0.7rem": "var(--r-07)",
    "0.8rem": "var(--r-08)",
    "0.85rem": "var(--r-085)",
    "0.9rem": "var(--r-09)",
    "0.95rem": "var(--r-095)",
    "1rem": "var(--r-1)",
    "1.05rem": "var(--r-105)",
    "1.15rem": "var(--r-115)",
    "8px": "var(--r-8px)",
    "10px": "var(--r-10px)",
    "12px": "var(--r-12px)",
    "14px": "var(--r-14px)",
    "16px": "var(--r-16px)",
    "20px": "var(--r-20px)",
    "calc(var(--radius) - 8px)": "var(--r-calc-m8)",
    "calc(var(--radius) - 6px)": "var(--r-calc-m6)",
    "calc(var(--radius) - 4px)": "var(--r-calc-m4)",
    "calc(var(--radius) - 2px)": "var(--r-calc-m2)",
    "calc(var(--radius) + 2px)": "var(--r-calc-p2)",
    "calc(var(--radius) + 4px)": "var(--r-calc-p4)",
    "calc(var(--radius) + 6px)": "var(--r-calc-p6)",
    "calc(var(--radius) + 2px) calc(var(--radius) + 2px) 0 0": "var(--r-calc-p2-top)",
}

lines = [
    ":root {",
    "  /* —— Shared tokens (Phase 0 = today's look) —— */",
]
for k, v in SHARED.items():
    lines.append(f"  --{k}: {v};")
lines += [
    "",
    '  --font-sans: var(--font-outfit), "Segoe UI", sans-serif;',
    "  --font-mono: ui-monospace, SFMono-Regular, Menlo, monospace;",
    "  --fs-xs: 0.68rem;",
    "  --fs-sm: 0.78rem;",
    "  --fs-base: 0.9rem;",
    "  --fs-md: 1.05rem;",
    "  --fs-lg: 1.35rem;",
    "  --fs-xl: 1.55rem;",
    "  --fs-2xl: clamp(2.4rem, 4vw, 3.4rem);",
    "  /* Exact fluid sizes used today (kept so titles don't jump) */",
    "  --fs-xl-fluid: clamp(1.55rem, 2.4vw, 2rem);",
    "  --fs-xl-fluid-2: clamp(1.6rem, 3vw, 2rem);",
    "  --fs-xl-fluid-3: clamp(1.45rem, 2.4vw, 1.95rem);",
    "  --fs-xl-fluid-4: clamp(1.45rem, 3vw, 1.9rem);",
    "  --fs-xl-fluid-5: clamp(1.45rem, 3vw, 2rem);",
    "  --fs-xl-fluid-6: clamp(1.35rem, 2.4vw, 1.85rem);",
    "",
    "  --sp-1: 4px;",
    "  --sp-2: 8px;",
    "  --sp-3: 12px;",
    "  --sp-4: 16px;",
    "  --sp-5: 20px;",
    "  --sp-6: 24px;",
    "  --sp-8: 32px;",
    "",
]
_radius_lines = [f"  --{k}: {v};" for k, v in RADIUS_EXACT.items()]
lines += _radius_lines + [
    "",
    "  --shadow-1: 0 10px 28px rgba(12, 31, 28, 0.08);",
    "  --shadow-pop: 0 18px 50px rgba(12, 31, 28, 0.08);",
    "",
    "  --control-h: 2.5rem;",
    "  --row-h: 2.75rem;",
    "  --hour-h: 3.5rem;",
    "  --sidebar-w: 248px;",
    "  --topbar-h: 3.25rem;",
    "",
    "  /* —— Legacy aliases —— */",
    "  --mist: var(--bg);",
    "  --ink-soft: var(--ink-muted);",
    "  --teal: var(--link);",
    "  --radius: var(--radius-lg);",
    "  --panel: var(--surface);",
    "  --shadow-soft: var(--shadow-pop);",
    '  --font-body: var(--font-outfit), "Segoe UI", sans-serif;',
    '  --font-display: var(--font-bricolage), "Avenir Next", sans-serif;',
    "",
    "  /* —— Existing supporting tokens —— */",
]
for k, v in EXISTING.items():
    lines.append(f"  --{k}: {v};")
lines += ["", "  /* —— Exact palette (every remaining literal) —— */"]
for k, v in palette.items():
    lines.append(f"  --{k}: {v};")
lines.append("}")
ROOT = "\n".join(lines) + "\n"


def hex_to_var(h: str) -> str:
    raw = h.lower()
    key = norm(expand3(raw) if len(raw) == 4 else raw)
    name = value_to_token.get(norm(raw)) or value_to_token.get(key)
    if not name:
        raise SystemExit(f"unmapped hex {h}")
    return f"var(--{name})"


def rgba_to_var(r: str) -> str:
    name = value_to_token.get(norm(r))
    if not name:
        raise SystemExit(f"unmapped rgba {r}")
    return f"var(--{name})"


def replace_hex(text: str) -> str:
    return re.sub(r"#[0-9a-fA-F]{3,8}\b", lambda m: hex_to_var(m.group(0)), text)


def replace_rgba(text: str) -> str:
    return re.sub(r"rgba?\([^)]+\)", lambda m: rgba_to_var(m.group(0)), text)


def replace_fs(text: str) -> str:
    def repl(m: re.Match[str]) -> str:
        val = m.group(1).strip()
        important = ""
        if val.endswith("!important"):
            important = " !important"
            val = val[: -len("!important")].strip()
        if val in ("inherit", "0") or val.startswith("var("):
            return m.group(0)
        mapped = FS_MAP.get(val)
        if not mapped:
            raise SystemExit(f"unmapped font-size {val!r}")
        return f"font-size: {mapped}{important};"

    return re.sub(r"font-size:\s*([^;]+);", repl, text)


def replace_br(text: str) -> str:
    def repl(m: re.Match[str]) -> str:
        val = m.group(1).strip()
        if val in ("0", "50%", "inherit") or val.startswith("var("):
            return m.group(0)
        mapped = RADIUS_MAP.get(val)
        if not mapped:
            raise SystemExit(f"unmapped border-radius {val!r}")
        return f"border-radius: {mapped};"

    return re.sub(r"border-radius:\s*([^;]+);", repl, text)


rest2 = replace_rgba(rest)
rest2 = replace_hex(rest2)
rest2 = replace_fs(rest2)
rest2 = replace_br(rest2)

out = prefix + ROOT + rest2
Path("/agent/repos/proflow/src/app/globals.css").write_text(out)

_, root, r = split_root(out)
print("hex outside", len(re.findall(r"#[0-9a-fA-F]{3,8}\b", r)))
print("rgba outside", len(re.findall(r"rgba?\([^)]+\)", r)))
print("palette tokens", len(palette))
print(
    "grep -c",
    len([l for l in out.splitlines() if re.search(r"#[0-9a-fA-F]{3,8}\b|rgba?\(", l)]),
)
bad_fs = []
for m in re.finditer(r"font-size:\s*([^;]+);", r):
    v = m.group(1).strip().replace(" !important", "").strip()
    if v in ("inherit", "0") or v.startswith("var("):
        continue
    bad_fs.append(v)
bad_br = []
for m in re.finditer(r"border-radius:\s*([^;]+);", r):
    v = m.group(1).strip()
    if v in ("0", "50%", "inherit") or v.startswith("var("):
        continue
    if all(
        p.strip().startswith("var(") or p.strip() in ("0", "50%")
        for p in v.replace("/", " ").split()
    ):
        continue
    bad_br.append(v)
print("bad fs", bad_fs)
print("bad br", bad_br)
