#!/usr/bin/env python3
"""Phase 0: tokenize globals.css — hex/rgba only in :root; collapse fs/radius."""

from __future__ import annotations

import re
from pathlib import Path

PATH = Path("src/app/globals.css")

# --- Font size collapse (px at 16px root) ---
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
    "clamp(1.35rem, 2.4vw, 1.85rem)": "var(--fs-xl)",
    "clamp(1.45rem, 2.4vw, 1.95rem)": "var(--fs-xl)",
    "clamp(1.45rem, 3vw, 1.9rem)": "var(--fs-xl)",
    "clamp(1.45rem, 3vw, 2rem)": "var(--fs-xl)",
    "clamp(1.55rem, 2.4vw, 2rem)": "var(--fs-xl)",
    "clamp(1.6rem, 3vw, 2rem)": "var(--fs-xl)",
    "clamp(1.85rem, 3.2vw, 2.55rem)": "var(--fs-2xl)",
    "clamp(1.85rem, 3vw, 2.5rem)": "var(--fs-2xl)",
    "clamp(1.85rem, 5.5vw, 2.6rem)": "var(--fs-2xl)",
    "clamp(2rem, 4vw, 2.75rem)": "var(--fs-2xl)",
    "clamp(2.4rem, 4vw, 3.4rem)": "var(--fs-2xl)",
    "clamp(2.6rem, 8vw, 3.6rem)": "var(--fs-2xl)",
    "clamp(3rem, 7vw, 4.6rem)": "var(--fs-2xl)",
}

# --- Radius collapse ---
RADIUS_MAP = {
    "0.3rem": "var(--radius-sm)",
    "0.35rem": "var(--radius-sm)",
    "0.4rem": "var(--radius-sm)",
    "0.45rem": "var(--radius-sm)",
    "0.5rem": "var(--radius-sm)",
    "8px": "var(--radius-sm)",
    "10px": "var(--radius-sm)",
    "0.55rem": "var(--radius-md)",
    "0.65rem": "var(--radius-md)",
    "0.7rem": "var(--radius-md)",
    "0.75rem": "var(--radius-md)",
    "0.8rem": "var(--radius-md)",
    "0.85rem": "var(--radius-md)",
    "12px": "var(--radius-md)",
    "14px": "var(--radius-md)",
    "16px": "var(--radius-md)",
    "0.9rem": "var(--radius-lg)",
    "0.95rem": "var(--radius-lg)",
    "1rem": "var(--radius-lg)",
    "1.05rem": "var(--radius-lg)",
    "1.15rem": "var(--radius-lg)",
    "18px": "var(--radius-lg)",
    "20px": "var(--radius-lg)",
    "var(--radius)": "var(--radius-lg)",
    "calc(var(--radius) - 8px)": "var(--radius-sm)",
    "calc(var(--radius) - 6px)": "var(--radius-sm)",
    "calc(var(--radius) - 4px)": "var(--radius-md)",
    "calc(var(--radius) - 2px)": "var(--radius-md)",
    "calc(var(--radius) + 2px)": "var(--radius-lg)",
    "calc(var(--radius) + 4px)": "var(--radius-lg)",
    "calc(var(--radius) + 6px)": "var(--radius-lg)",
    "calc(var(--radius) + 2px) calc(var(--radius) + 2px) 0 0": "var(--radius-lg) var(--radius-lg) 0 0",
    "999px": "var(--radius-pill)",
    "40% 60% 55% 45%": "var(--radius-blob-a)",
    "55% 45% 40% 60%": "var(--radius-blob-b)",
}

# Hex → nearest shared / supporting token (keys lowercased)
HEX_TO_TOKEN = {
    "#0c1f1c": "var(--ink)",
    "#2a403a": "var(--ink-muted)",
    "#eef3f0": "var(--bg)",
    "#d5e3dc": "var(--surface-sunk)",
    "#1f7a68": "var(--link)",
    "#b7e4d6": "var(--teal-soft)",
    "#c45c26": "var(--warn)",
    "#d6ff3f": "var(--accent)",
    "#10241c": "var(--accent-ink)",
    "#fff": "var(--white)",
    "#ffffff": "var(--white)",
    "#000": "var(--black)",
    "#111": "var(--black)",
    # status pairs (today's look)
    "#e6f3ea": "var(--success-bg)",
    "#1f5a38": "var(--success-ink)",
    "#0f4b3d": "var(--success-ink)",
    "#dce8ff": "var(--info-bg)",
    "#1d3f7a": "var(--info-ink)",
    "#ffe7b8": "var(--warn-bg)",
    "#ffe8b5": "var(--warn-bg)",
    "#ffe0c2": "var(--warn-bg)",
    "#ffe9a8": "var(--warn-bg)",
    "#7a4a00": "var(--warn-ink)",
    "#7a3b00": "var(--warn-ink)",
    "#7a3410": "var(--warn-ink)",
    "#6b3d00": "var(--warn-ink)",
    "#6a4d00": "var(--warn-ink)",
    "#f0e0de": "var(--danger-bg)",
    "#ffe9e5": "var(--danger-bg)",
    "#ffd4c4": "var(--danger-bg)",
    "#f0d7d7": "var(--danger-bg)",
    "#7a1f16": "var(--danger-ink)",
    "#7a1f1f": "var(--danger-ink)",
    "#7a1c14": "var(--danger-ink)",
    "#8b1e14": "var(--danger-ink)",
    "#b42318": "var(--danger-ink)",
    "#9b2c2c": "var(--danger-ink)",
    "#9a3030": "var(--danger-ink)",
    "#6d1515": "var(--danger-ink)",
    "#e4e7e5": "var(--neutral-bg)",
    "#4a5551": "var(--neutral-ink)",
    "#94a3b8": "var(--tech-unassigned)",
    "#9a9a9a": "var(--tech-unassigned)",
    "#7a8f86": "var(--tech-unassigned)",
    # tech palette (today's CREW_COLORS + close)
    "#2f5d9f": "var(--tech-3)",
    "#2f6fed": "var(--tech-3)",
    "#5b3d8f": "var(--tech-5)",
    "#0f5c4c": "var(--tech-6)",
    "#8a2f4b": "var(--palette-rose)",
    "#3d6b2f": "var(--palette-olive)",
    # atmosphere / greens (exact preserve via named tokens)
    "#c9f5df": "var(--atm-1)",
    "#f4ffb8": "var(--atm-2)",
    "#9fd7c8": "var(--atm-3)",
    "#f5f8f6": "var(--atm-4)",
    "#e4efe9": "var(--atm-5)",
    "#d8e8e1": "var(--atm-6)",
    "#16352e": "var(--ink-hover)",
    "#f4fff8": "var(--mint-bright)",
    "#c5d2cc": "var(--muted-chip)",
    "#0f172a": "var(--slate-ink)",
    "#9fe870": "var(--accent-mid)",
    "#eef5f1": "var(--bg-tint)",
    "#efe6d8": "var(--sand-bg)",
    "#5c3d12": "var(--sand-ink)",
    "#102820": "var(--ink-deep)",
    "#eafff5": "var(--mint-ink)",
    "#5a7a6c": "var(--muted-teal)",
    "#f7faf8": "var(--bg-soft)",
    "#c4a574": "var(--sand-mid)",
    "#a67c52": "var(--sand-deep)",
    "#071612": "var(--ink-deepest)",
    "#0a1624": "var(--navy-deep)",
    "#0b3d6e": "var(--info-deep)",
    "#0f3d34": "var(--teal-deep)",
    "#0f4a63": "var(--info-mid)",
    "#0f4f40": "var(--teal-deep-2)",
    "#15241f": "var(--ink-map)",
    "#163552": "var(--navy-mid)",
    "#1a1712": "var(--brown-ink)",
    "#1a3d34": "var(--teal-deep-3)",
    "#1a5c4c": "var(--teal-mid)",
    "#1a5f8a": "var(--info-bright)",
    "#1c2f28": "var(--ink-panel)",
    "#1f5f7a": "var(--info-teal)",
    "#2d463c": "var(--ink-soft-2)",
    "#3a5a4e": "var(--ink-soft-3)",
    "#3aa68c": "var(--teal-bright)",
    "#3d3220": "var(--brown-mid)",
    "#3d524a": "var(--ink-soft-4)",
    "#5c4a28": "var(--sand-ink-2)",
    "#5c5348": "var(--stone)",
    "#5c6570": "var(--slate-muted)",
    "#6a4d12": "var(--sand-ink-3)",
    "#6d4a28": "var(--sand-ink-4)",
    "#7a2e1b": "var(--warn-deep)",
    "#9aa8a1": "var(--muted-grey)",
    "#9ad7ff": "var(--sky)",
    "#a84a1c": "var(--warn-mid)",
    "#b45309": "var(--warn-amber)",
    "#b7cfc4": "var(--mist-chip)",
    "#b8860b": "var(--gold)",
    "#b8894a": "var(--gold-soft)",
    "#c4a035": "var(--gold-mid)",
    "#c5d9d0": "var(--mist-row)",
    "#cfe0d8": "var(--mist-row-2)",
    "#d4a017": "var(--gold-bright)",
    "#d7e8e1": "var(--mist-map)",
    "#d8ebe3": "var(--mist-map-2)",
    "#d9eef8": "var(--sky-bg)",
    "#dce8e2": "var(--mist-line)",
    "#e08a4f": "var(--warn-peach)",
    "#e8eee9": "var(--bg-alt)",
    "#e8f0ec": "var(--bg-alt-2)",
    "#e8f1ec": "var(--bg-map)",
    "#e8f6ff": "var(--sky-bg-2)",
    "#e8ff8a": "var(--accent-wash)",
    "#efe2c8": "var(--sand-bg-2)",
    "#f3efe6": "var(--sand-bg-3)",
    "#f4f7f2": "var(--bg-alt-3)",
    "#f4faf6": "var(--bg-alt-4)",
    "#f4ffd0": "var(--accent-pale)",
    "#f7fbf8": "var(--bg-soft-2)",
    "#ffb066": "var(--warn-peach-2)",
    "#ffd27a": "var(--warn-yellow)",
    "#ffe8d6": "var(--warn-bg-2)",
    "#fff8f2": "var(--warn-bg-3)",
}

# rgba(r,g,b,a) base → CSS var for color-mix
RGBA_BASES = {
    (12, 31, 28): "--ink",
    (42, 64, 58): "--ink-muted",
    (31, 122, 104): "--link",
    (214, 255, 63): "--accent",
    (183, 228, 214): "--teal-soft",
    (196, 92, 38): "--warn",
    (255, 255, 255): "--white",
    (0, 0, 0): "--black",
    (232, 240, 236): "--mist-wash",
    (238, 243, 240): "--bg",
    (238, 245, 241): "--bg-tint",
    (244, 255, 248): "--mint-bright",
    (244, 255, 184): "--atm-2",
    (244, 248, 246): "--atm-4",
    (245, 248, 246): "--atm-4",
    (122, 31, 22): "--danger-ink",
    (122, 74, 0): "--warn-ink",
    (138, 47, 75): "--palette-rose",
    (7, 22, 18): "--ink-deepest",
    (7, 18, 16): "--ink-deepest",
    (26, 61, 52): "--teal-deep-3",
    (20, 40, 34): "--ink-panel",
    (12, 40, 36): "--ink-panel",
    (213, 227, 220): "--surface-sunk",
    (201, 245, 223): "--atm-1",
    (166, 124, 82): "--sand-deep",
    (255, 231, 184): "--warn-bg",
    (255, 233, 168): "--warn-bg",
    (255, 248, 220): "--warn-bg-3",
    (255, 244, 214): "--warn-bg-2",
    (255, 230, 210): "--warn-bg-2",
    (255, 210, 122): "--warn-yellow",
    (154, 215, 255): "--sky",
    (232, 246, 255): "--sky-bg-2",
    (232, 242, 236): "--bg-alt-2",
    (160, 40, 30): "--danger-ink",
    (120, 170, 210): "--sky",
    (180, 220, 210): "--atm-3",
}


def parse_rgba(s: str) -> tuple[int, int, int, float] | None:
    m = re.match(
        r"rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+))?\s*\)",
        s.strip(),
    )
    if not m:
        return None
    r, g, b = int(m.group(1)), int(m.group(2)), int(m.group(3))
    a = float(m.group(4)) if m.group(4) is not None else 1.0
    return r, g, b, a


def rgba_to_expr(s: str) -> str | None:
    parsed = parse_rgba(s)
    if not parsed:
        return None
    r, g, b, a = parsed
    base = RGBA_BASES.get((r, g, b))
    if not base:
        return None
    if a >= 0.999:
        return f"var({base})"
    if a <= 0.001:
        return "transparent"
    pct = round(a * 100, 3)
    if pct == int(pct):
        pct_s = str(int(pct))
    else:
        pct_s = str(pct).rstrip("0").rstrip(".")
    # Brief: translucent white glass → --surface when ~0.55–0.9
    if base == "--white" and 0.5 <= a <= 0.95:
        # Keep visual fidelity via color-mix on white rather than forcing all to --surface;
        # --surface itself is today's panel (0.72 white). Common 0.72 → --surface.
        if abs(a - 0.72) < 0.02:
            return "var(--surface)"
        if abs(a - 0.9) < 0.02:
            return "var(--panel-strong)"
        if abs(a - 0.55) < 0.03:
            return "var(--sidebar-bg)"
    return f"color-mix(in srgb, var({base}) {pct_s}%, transparent)"


ROOT_BLOCK = """:root {
  /* —— Shared tokens (Phase 0 = today's look) —— */
  --bg: #eef3f0;
  --surface: rgba(255, 255, 255, 0.72);
  --surface-sunk: #d5e3dc;
  --sidebar-bg: rgba(255, 255, 255, 0.55);
  --sidebar-ink: #0c1f1c;
  --sidebar-ink-muted: #2a403a;
  --sidebar-active-bg: rgba(12, 31, 28, 0.07);
  --line: rgba(12, 31, 28, 0.12);
  --line-strong: rgba(12, 31, 28, 0.22);
  --ink: #0c1f1c;
  --ink-muted: #2a403a;
  --ink-faint: rgba(42, 64, 58, 0.58);
  --link: #1f7a68;
  --primary-bg: #0c1f1c;
  --primary-ink: #d6ff3f;
  --focus: #1f7a68;
  --success-bg: #e6f3ea;
  --success-ink: #1f5a38;
  --info-bg: #dce8ff;
  --info-ink: #1d3f7a;
  --warn-bg: #ffe7b8;
  --warn-ink: #7a4a00;
  --danger-bg: #f0e0de;
  --danger-ink: #7a1f16;
  --neutral-bg: #e4e7e5;
  --neutral-ink: #4a5551;
  --tech-1: #1f7a68;
  --tech-2: #c45c26;
  --tech-3: #2f5d9f;
  --tech-4: #7a4a00;
  --tech-5: #5b3d8f;
  --tech-6: #0f5c4c;
  --tech-unassigned: #94a3b8;

  --font-sans: var(--font-outfit), "Segoe UI", sans-serif;
  --font-mono: ui-monospace, SFMono-Regular, Menlo, monospace;
  --fs-xs: 0.68rem;
  --fs-sm: 0.78rem;
  --fs-base: 0.9rem;
  --fs-md: 1.05rem;
  --fs-lg: 1.35rem;
  --fs-xl: clamp(1.55rem, 2.4vw, 2rem);
  --fs-2xl: clamp(2.4rem, 4vw, 3.4rem);

  --sp-1: 4px;
  --sp-2: 8px;
  --sp-3: 12px;
  --sp-4: 16px;
  --sp-5: 20px;
  --sp-6: 24px;
  --sp-8: 32px;

  --radius-sm: 0.35rem;
  --radius-md: 0.75rem;
  --radius-lg: 1.125rem;
  --radius-pill: 999px;
  --radius-blob-a: 40% 60% 55% 45%;
  --radius-blob-b: 55% 45% 40% 60%;

  --shadow-1: 0 10px 28px rgba(12, 31, 28, 0.08);
  --shadow-pop: 0 18px 50px rgba(12, 31, 28, 0.08);

  --control-h: 2.5rem;
  --row-h: 2.75rem;
  --hour-h: 3.5rem;
  --sidebar-w: 248px;
  --topbar-h: 3.25rem;

  /* —— Legacy aliases —— */
  --mist: var(--bg);
  --ink-soft: var(--ink-muted);
  --teal: var(--link);
  --radius: var(--radius-lg);
  --panel: var(--surface);
  --shadow-soft: var(--shadow-pop);
  --font-body: var(--font-sans);
  --font-display: var(--font-bricolage), "Avenir Next", sans-serif;

  /* —— Existing supporting tokens (today's values) —— */
  --mist-deep: var(--surface-sunk);
  --panel-strong: rgba(255, 255, 255, 0.9);
  --accent: #d6ff3f;
  --accent-ink: #10241c;
  --teal-soft: #b7e4d6;
  --warn: #c45c26;
  --white: #ffffff;
  --black: #000000;
  --mist-wash: #e8f0ec;

  /* —— Atmosphere / palette (exact today's literals) —— */
  --atm-1: #c9f5df;
  --atm-2: #f4ffb8;
  --atm-3: #9fd7c8;
  --atm-4: #f5f8f6;
  --atm-5: #e4efe9;
  --atm-6: #d8e8e1;
  --ink-hover: #16352e;
  --mint-bright: #f4fff8;
  --muted-chip: #c5d2cc;
  --slate-ink: #0f172a;
  --accent-mid: #9fe870;
  --bg-tint: #eef5f1;
  --sand-bg: #efe6d8;
  --sand-ink: #5c3d12;
  --ink-deep: #102820;
  --mint-ink: #eafff5;
  --muted-teal: #5a7a6c;
  --bg-soft: #f7faf8;
  --sand-mid: #c4a574;
  --sand-deep: #a67c52;
  --ink-deepest: #071612;
  --navy-deep: #0a1624;
  --info-deep: #0b3d6e;
  --teal-deep: #0f3d34;
  --info-mid: #0f4a63;
  --teal-deep-2: #0f4f40;
  --ink-map: #15241f;
  --navy-mid: #163552;
  --brown-ink: #1a1712;
  --teal-deep-3: #1a3d34;
  --teal-mid: #1a5c4c;
  --info-bright: #1a5f8a;
  --ink-panel: #1c2f28;
  --info-teal: #1f5f7a;
  --ink-soft-2: #2d463c;
  --ink-soft-3: #3a5a4e;
  --teal-bright: #3aa68c;
  --brown-mid: #3d3220;
  --ink-soft-4: #3d524a;
  --sand-ink-2: #5c4a28;
  --stone: #5c5348;
  --slate-muted: #5c6570;
  --sand-ink-3: #6a4d12;
  --sand-ink-4: #6d4a28;
  --warn-deep: #7a2e1b;
  --muted-grey: #9aa8a1;
  --sky: #9ad7ff;
  --warn-mid: #a84a1c;
  --warn-amber: #b45309;
  --mist-chip: #b7cfc4;
  --gold: #b8860b;
  --gold-soft: #b8894a;
  --gold-mid: #c4a035;
  --mist-row: #c5d9d0;
  --mist-row-2: #cfe0d8;
  --gold-bright: #d4a017;
  --mist-map: #d7e8e1;
  --mist-map-2: #d8ebe3;
  --sky-bg: #d9eef8;
  --mist-line: #dce8e2;
  --warn-peach: #e08a4f;
  --bg-alt: #e8eee9;
  --bg-alt-2: #e8f0ec;
  --bg-map: #e8f1ec;
  --sky-bg-2: #e8f6ff;
  --accent-wash: #e8ff8a;
  --sand-bg-2: #efe2c8;
  --sand-bg-3: #f3efe6;
  --bg-alt-3: #f4f7f2;
  --bg-alt-4: #f4faf6;
  --accent-pale: #f4ffd0;
  --bg-soft-2: #f7fbf8;
  --warn-peach-2: #ffb066;
  --warn-yellow: #ffd27a;
  --warn-bg-2: #ffe8d6;
  --warn-bg-3: #fff8f2;
  --palette-rose: #8a2f4b;
  --palette-olive: #3d6b2f;
}
"""


def split_root(content: str) -> tuple[str, str, str]:
    m = re.search(r":root\s*\{", content)
    if not m:
        raise SystemExit("no :root")
    start = m.start()
    brace = m.end() - 1
    depth = 0
    end = None
    for i, c in enumerate(content[brace:], brace):
        if c == "{":
            depth += 1
        elif c == "}":
            depth -= 1
            if depth == 0:
                end = i + 1
                break
    assert end is not None
    return content[:start], content[start:end], content[end:]


def replace_hex(text: str) -> str:
    def repl(m: re.Match[str]) -> str:
        h = m.group(0)
        key = h.lower()
        if key in HEX_TO_TOKEN:
            return HEX_TO_TOKEN[key]
        # expand 3-digit
        if len(key) == 4:
            key2 = "#" + "".join(ch * 2 for ch in key[1:])
            if key2 in HEX_TO_TOKEN:
                return HEX_TO_TOKEN[key2]
        raise SystemExit(f"unmapped hex: {h}")

    return re.sub(r"#[0-9a-fA-F]{3,8}\b", repl, text)


def replace_rgba(text: str) -> str:
    def repl(m: re.Match[str]) -> str:
        raw = m.group(0)
        expr = rgba_to_expr(raw)
        if expr is None:
            raise SystemExit(f"unmapped rgba: {raw}")
        return expr

    return re.sub(r"rgba?\([^)]+\)", repl, text)


def replace_font_sizes(text: str) -> str:
    def repl(m: re.Match[str]) -> str:
        val = m.group(1).strip()
        important = ""
        if val.endswith("!important"):
            important = " !important"
            val = val[: -len("!important")].strip()
        if val in ("inherit", "0"):
            return m.group(0)
        if val.startswith("var("):
            return m.group(0)
        mapped = FS_MAP.get(val)
        if not mapped:
            raise SystemExit(f"unmapped font-size: {val!r}")
        return f"font-size: {mapped}{important};"

    return re.sub(r"font-size:\s*([^;]+);", repl, text)


def replace_radii(text: str) -> str:
    def repl(m: re.Match[str]) -> str:
        val = m.group(1).strip()
        if val in ("0", "50%", "inherit") or val.startswith("var("):
            return m.group(0)
        mapped = RADIUS_MAP.get(val)
        if not mapped:
            raise SystemExit(f"unmapped border-radius: {val!r}")
        return f"border-radius: {mapped};"

    return re.sub(r"border-radius:\s*([^;]+);", repl, text)


def main() -> None:
    content = PATH.read_text()
    prefix, _old_root, rest = split_root(content)

    rest = replace_rgba(rest)
    rest = replace_hex(rest)
    rest = replace_font_sizes(rest)
    rest = replace_radii(rest)

    # Also update @theme if it references old names — keep as-is (aliases work)
    out = prefix + ROOT_BLOCK + rest
    PATH.write_text(out)
    print("wrote", PATH)

    # Verify
    new = PATH.read_text()
    p, root, r = split_root(new)
    hex_rest = re.findall(r"#[0-9a-fA-F]{3,8}\b", r)
    rgba_rest = re.findall(r"rgba?\([^)]+\)", r)
    print("hex outside :root:", len(hex_rest))
    print("rgba outside :root:", len(rgba_rest))
    if hex_rest:
        print("remaining hex:", sorted(set(hex_rest))[:20])
    if rgba_rest:
        print("remaining rgba:", sorted(set(rgba_rest))[:20])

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
        # allow compound of vars
        if all(part.strip().startswith("var(") or part.strip() in ("0", "50%") for part in v.replace("/", " ").split()):
            continue
        bad_br.append(v)
    print("bad font-size:", len(bad_fs), bad_fs[:10])
    print("bad border-radius:", len(bad_br), bad_br[:10])


if __name__ == "__main__":
    main()
