#!/usr/bin/env python3
"""Build the standalone ADC mind map from its JSON data and source files.

Usage:
    python3 build.py

Outputs:
    index.html            single-file, offline interactive mind map
    adc-mindmap.md        editable Markdown outline
"""

from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA_PATH = ROOT / "adc-mindmap.json"
TEMPLATE_PATH = ROOT / "src" / "template.html"
STYLES_PATH = ROOT / "src" / "styles.css"
SCRIPT_PATH = ROOT / "src" / "app.js"
HTML_PATH = ROOT / "index.html"
MARKDOWN_PATH = ROOT / "adc-mindmap.md"

CN_NUMERALS = ["一", "二", "三", "四", "五", "六", "七", "八", "九"]


def count_data(data: dict) -> dict:
    topics = [topic for chapter in data["chapters"] for topic in chapter["topics"]]
    return {
        "chapters": len(data["chapters"]),
        "topics": len(topics),
        "points": sum(len(topic.get("points", [])) for topic in topics),
        "roles": sum(len(topic.get("role", [])) for topic in topics),
    }


def build_markdown(data: dict) -> str:
    stats = count_data(data)
    lines = [
        f"# {data['title']}",
        "",
        f"> {data['subtitle']}",
        "",
        "> {chapters} 大章节 · {topics} 个主题 · {points} 条要点 · {roles} 项你的作用".format(
            chapters=stats["chapters"],
            topics=stats["topics"],
            points=stats["points"],
            roles=stats["roles"],
        ),
        "",
    ]

    for chapter_index, chapter in enumerate(data["chapters"]):
        lines.extend([f"## {CN_NUMERALS[chapter_index]}、{chapter['title']}", ""])
        label = chapter.get("pointsLabel", "要点")
        for topic_index, topic in enumerate(chapter["topics"]):
            lines.extend([f"### {topic_index + 1}. {topic['title']}", ""])
            if topic.get("points"):
                lines.extend([f"**{label}**", ""])
                lines.extend(f"- {item}" for item in topic["points"])
                lines.append("")
            if topic.get("role"):
                lines.extend(["**你的作用**", ""])
                lines.extend(f"- {item}" for item in topic["role"])
                lines.append("")

    return "\n".join(lines).rstrip() + "\n"


def main() -> None:
    data = json.loads(DATA_PATH.read_text(encoding="utf-8"))
    template = TEMPLATE_PATH.read_text(encoding="utf-8")
    styles = STYLES_PATH.read_text(encoding="utf-8")
    script = SCRIPT_PATH.read_text(encoding="utf-8")

    data_payload = json.dumps(data, ensure_ascii=False, indent=2).replace("</", "<\\/")
    html = (
        template.replace("/*__STYLES__*/", styles)
        .replace("__ADC_DATA_JSON__", data_payload)
        .replace("/*__SCRIPT__*/", script)
    )
    HTML_PATH.write_text(html, encoding="utf-8")
    MARKDOWN_PATH.write_text(build_markdown(data), encoding="utf-8")

    stats = count_data(data)
    print(
        "Built {html} ({kb:.1f} KB) and {md}".format(
            html=HTML_PATH.name, kb=HTML_PATH.stat().st_size / 1024, md=MARKDOWN_PATH.name
        )
    )
    print(
        "Content: {chapters} chapters, {topics} topics, {points} points, {roles} role items".format(
            **stats
        )
    )


if __name__ == "__main__":
    main()
