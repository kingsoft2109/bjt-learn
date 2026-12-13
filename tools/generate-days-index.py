#!/usr/bin/env python3
"""
Generate data/exams/days.json — the daily-practice index (manifest).

Single source of truth for the list of daily practice sets, shared by:
  - the website (gym.html and the other shell pages fetch this file first,
    then load each day listed in it; they fall back to a built-in list
    when the fetch fails)
  - the Android app (fetch this file, render the day list, then fetch
    each day's dataUrl on demand)

Usage:
  python3 tools/generate-days-index.py

Run it after adding/editing any data/exams/day<N>.json file.
It validates every day file (questionCount == len(questions),
segmentCount == len(segments)) and fails loudly instead of writing
a broken index.
"""
import json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EXAMS = ROOT / "data" / "exams"
OUT = EXAMS / "days.json"
GENERATED_AT = "2026-12-13"  # bump when regenerating

TYPE_LABELS = {
    "choukai":    {"ja": "聴解",   "vi": "Nghe hiểu",        "en": "Listening"},
    "choudokkai": {"ja": "聴読解", "vi": "Nghe–Đọc hiểu",    "en": "Listening & Reading"},
    "dokkai":     {"ja": "読解",   "vi": "Đọc hiểu",         "en": "Reading"},
}

def strip_html(text):
    if not text:
        return ""
    text = re.sub(r"<[^>]+>", "", text)
    return re.sub(r"\s+", " ", text).strip()

def ans_format(questions):
    kinds = set()
    for q in questions:
        a = q.get("ans")
        if isinstance(a, str) and a.isalpha():
            kinds.add("letter")
        elif isinstance(a, (str, int)) and str(a).isdigit():
            kinds.add("number")
        else:
            kinds.add("other")
    if kinds == {"letter"}:
        return "letter"   # ans is "A".."D"
    if kinds == {"number"}:
        return "number"   # ans is "1".."4"
    return "mixed"

def main():
    day_files = [p for p in EXAMS.glob("day*.json")
                 if re.fullmatch(r"day\d+\.json", p.name)]
    day_files = sorted(
        day_files,
        key=lambda p: int(re.search(r"day(\d+)\.json$", p.name).group(1)),
    )
    if not day_files:
        sys.exit("No day*.json files found in data/exams/")

    days, errors, total_questions = [], [], 0
    for path in day_files:
        n = int(re.search(r"day(\d+)\.json$", path.name).group(1))
        cfg = json.loads(path.read_text(encoding="utf-8"))
        questions = cfg.get("questions") or []
        segments = cfg.get("segments") or {}
        if cfg.get("questionCount") != len(questions):
            errors.append(f"{path.name}: questionCount={cfg.get('questionCount')} but {len(questions)} questions")
        if isinstance(segments, dict) and cfg.get("segmentCount") not in (None, len(segments)):
            errors.append(f"{path.name}: segmentCount={cfg.get('segmentCount')} but {len(segments)} segments")

        seg_list, audio, images = [], [], []
        if isinstance(segments, dict):
            for key in sorted(segments.keys(), key=lambda k: int(k) if str(k).isdigit() else 0):
                seg = segments[key] or {}
                entry = {"index": int(key) if str(key).isdigit() else key,
                         "title": seg.get("title") or "",
                         "mp3": seg.get("mp3")}
                seg_list.append(entry)
                if seg.get("mp3"):
                    audio.append(seg["mp3"])
        for q in questions:
            if q.get("audio"):
                audio.append(q["audio"])
            if q.get("img"):
                images.append(q["img"])
        for p in cfg.get("practice") or []:
            if p.get("audio"):
                audio.append(p["audio"])
            if p.get("img"):
                images.append(p["img"])
        audio = sorted(set(audio)); images = sorted(set(images))
        total_questions += len(questions)

        days.append({
            "day": n,
            "id": cfg.get("id") or f"day{n}",
            "tag": f"ngay-{n}",
            "type": cfg.get("type") or "",
            "typeLabel": TYPE_LABELS.get(cfg.get("type"), {"ja": "", "vi": "", "en": ""}),
            "title": strip_html(cfg.get("title")),
            "titleHtml": cfg.get("title") or "",
            "subtitle": cfg.get("subtitle") or "",
            "timeSeconds": cfg.get("timeSeconds") or 0,
            "timeMinutes": round((cfg.get("timeSeconds") or 0) / 60),
            "questionCount": len(questions),
            "segmentCount": len(seg_list),
            "segLabel": cfg.get("segLabel") or "",
            "segments": seg_list,
            "ansFormat": ans_format(questions),
            "media": {"audio": audio, "images": images},
            "dataUrl": f"data/exams/day{n}.json",
            "hasJs": (EXAMS / f"day{n}.js").exists(),
            "sizeBytes": path.stat().st_size,
        })

    if errors:
        print("VALIDATION FAILED:")
        [print(" -", e) for e in errors]
        sys.exit(1)

    manifest = {
        "schemaVersion": 1,
        "kind": "bjt.dailyPracticeIndex",
        "generatedAt": GENERATED_AT,
        "baseUrl": "https://kingsoft2109.github.io/bjt-learn/",
        "totalDays": len(days),
        "totalQuestions": total_questions,
        "days": days,
    }
    OUT.write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"Wrote {OUT.relative_to(ROOT)}: {len(days)} days, {total_questions} questions")

if __name__ == "__main__":
    main()
