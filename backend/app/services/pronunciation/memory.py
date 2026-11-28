import json
import logging
import os
from pathlib import Path
import tempfile
import threading
from datetime import datetime, timezone
from typing import Dict, List, Optional

logger = logging.getLogger("voxloom.pronunciation.memory")

SCHEMA_VERSION = 1
MAX_ENTRIES = 200
DEFAULT_MEMORY_PATH = Path(__file__).resolve().parents[3] / "data" / "pronunciation_memory.json"


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class PronunciationMemory:
    def __init__(self, path: Optional[Path] = None):
        self.path = Path(path) if path else DEFAULT_MEMORY_PATH
        self._lock = threading.RLock()
        self._entries: List[Dict] = []
        self._load()

    def _load(self) -> None:
        if not self.path.exists():
            return
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
            entries = data.get("entries", []) if isinstance(data, dict) else []
            if not isinstance(entries, list):
                raise ValueError("entries não é uma lista")
            self._entries = [
                self._clean_entry(entry) for entry in entries if isinstance(entry, dict)
            ]
        except Exception as exc:
            logger.warning("Memória de pronúncia inválida em %s: %s", self.path, exc)
            self._entries = []

    @staticmethod
    def _clean_entry(entry: Dict) -> Dict:
        examples = entry.get("examples", [])
        if not isinstance(examples, list):
            examples = []
        return {
            "word": str(entry.get("word", "")).strip().lower(),
            "category": str(entry.get("category", "")).strip(),
            "count": max(1, int(entry.get("count", 1))),
            "last_seen": str(entry.get("last_seen", "")),
            "avg_score": max(0.0, min(100.0, float(entry.get("avg_score", 0.0)))),
            "examples": [str(item) for item in examples[:3]],
            "last_source": str(entry.get("last_source", "conversation")),
        }

    def _save(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        payload = {
            "schema_version": SCHEMA_VERSION,
            "entries": self._entries,
        }
        handle = tempfile.NamedTemporaryFile(
            "w",
            encoding="utf-8",
            dir=str(self.path.parent),
            prefix=".pronunciation-memory-",
            suffix=".tmp",
            delete=False,
        )
        temp_path = Path(handle.name)
        try:
            with handle:
                json.dump(payload, handle, ensure_ascii=False, indent=2)
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(temp_path, self.path)
        except Exception:
            temp_path.unlink(missing_ok=True)
            raise

    def record_issues(self, issues: List[Dict], source: str = "conversation") -> None:
        if not issues:
            return
        with self._lock:
            now = _now()
            for issue in issues:
                word = str(issue.get("word", "")).strip().lower()
                category = str(issue.get("category", "")).strip()
                if not word or not category:
                    continue

                score = float(issue.get("score", 0.0))
                heard = str(issue.get("heardIpa", "")).strip()
                existing = next(
                    (
                        entry
                        for entry in self._entries
                        if entry["word"] == word and entry["category"] == category
                    ),
                    None,
                )
                if existing is None:
                    self._entries.append(
                        {
                            "word": word,
                            "category": category,
                            "count": 1,
                            "last_seen": now,
                            "avg_score": max(0.0, min(100.0, score)),
                            "examples": [heard] if heard else [],
                            "last_source": source,
                        }
                    )
                else:
                    previous_count = existing["count"]
                    existing["avg_score"] = round(
                        (existing["avg_score"] * previous_count + score)
                        / (previous_count + 1),
                        1,
                    )
                    existing["count"] = previous_count + 1
                    existing["last_seen"] = now
                    existing["last_source"] = source
                    if heard and heard not in existing["examples"]:
                        existing["examples"] = (existing["examples"] + [heard])[-3:]

            if len(self._entries) > MAX_ENTRIES:
                self._entries.sort(
                    key=lambda item: (item.get("last_seen", ""), item.get("count", 0)),
                    reverse=True,
                )
                self._entries = self._entries[:MAX_ENTRIES]

            try:
                self._save()
            except Exception:
                logger.exception("Não foi possível salvar a memória de pronúncia")

    def summary(self) -> Dict[str, object]:
        with self._lock:
            entries = sorted(
                self._entries,
                key=lambda item: (item.get("count", 0), item.get("last_seen", "")),
                reverse=True,
            )
            return {
                "schemaVersion": SCHEMA_VERSION,
                "entries": [dict(entry) for entry in entries],
                "total": len(entries),
            }

    def clear(self) -> None:
        with self._lock:
            self._entries = []
            self._save()
