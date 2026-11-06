import json
from pathlib import Path
from typing import Any, Dict, List

CAMPAIGN_DIR = (
    Path(__file__).resolve().parent.parent.parent / "data" / "campaign"
)

QUESTIONS_PER_TASK = 8
TASKS_PER_PHASE = 5

REQUIRED_PHASE_FIELDS = ("id", "title", "grammar", "intro_pt")
REQUIRED_TASK_FIELDS = ("id", "title", "grammar", "intro_pt", "questions")
REQUIRED_QUESTION_FIELDS = ("id", "prompt", "target", "model_answer", "hint_pt")


class CampaignContentError(ValueError):
    """Raised when campaign content is missing or malformed."""


def _require_text(obj: Dict[str, Any], fields: tuple, where: str) -> None:
    missing = [
        field
        for field in fields
        if not isinstance(obj.get(field), str) or not obj[field].strip()
    ]
    if missing:
        raise CampaignContentError(
            f"{where}: missing or empty fields: {', '.join(missing)}"
        )


def validate_phase(data: Dict[str, Any]) -> None:
    if not isinstance(data, dict):
        raise CampaignContentError("phase must be a JSON object")

    _require_text(data, REQUIRED_PHASE_FIELDS, "phase")

    tasks = data.get("tasks")
    if not isinstance(tasks, list) or not tasks:
        raise CampaignContentError(f"phase {data.get('id')}: tasks must be a non-empty list")

    is_test = bool(data.get("is_test"))
    if not is_test and len(tasks) != TASKS_PER_PHASE:
        raise CampaignContentError(
            f"phase {data['id']}: expected {TASKS_PER_PHASE} tasks, got {len(tasks)}"
        )

    seen_task_ids: set[str] = set()
    seen_question_ids: set[str] = set()

    for task in tasks:
        if not isinstance(task, dict):
            raise CampaignContentError(f"phase {data['id']}: each task must be an object")
        _require_text(task, REQUIRED_TASK_FIELDS[:-1], f"phase {data['id']} task")
        task_id = task["id"]
        if task_id in seen_task_ids:
            raise CampaignContentError(f"duplicate task id: {task_id}")
        seen_task_ids.add(task_id)

        questions = task.get("questions")
        if not isinstance(questions, list) or len(questions) != QUESTIONS_PER_TASK:
            raise CampaignContentError(
                f"task {task_id}: expected {QUESTIONS_PER_TASK} questions, "
                f"got {len(questions) if isinstance(questions, list) else 'none'}"
            )

        for question in questions:
            if not isinstance(question, dict):
                raise CampaignContentError(f"task {task_id}: each question must be an object")
            _require_text(question, REQUIRED_QUESTION_FIELDS, f"task {task_id} question")
            question_id = question["id"]
            if question_id in seen_question_ids:
                raise CampaignContentError(f"duplicate question id: {question_id}")
            seen_question_ids.add(question_id)


def load_phases() -> List[Dict[str, Any]]:
    if not CAMPAIGN_DIR.exists():
        raise CampaignContentError(f"campaign directory not found: {CAMPAIGN_DIR}")

    phases: List[Dict[str, Any]] = []
    seen_phase_ids: set[str] = set()
    seen_question_ids: set[str] = set()

    for path in sorted(CAMPAIGN_DIR.glob("phase-*.json")):
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            raise CampaignContentError(f"failed to read {path.name}: {exc}") from exc

        validate_phase(data)

        phase_id = data["id"]
        if phase_id in seen_phase_ids:
            raise CampaignContentError(f"duplicate phase id: {phase_id}")
        seen_phase_ids.add(phase_id)

        for task in data["tasks"]:
            for question in task["questions"]:
                if question["id"] in seen_question_ids:
                    raise CampaignContentError(
                        f"duplicate question id across phases: {question['id']}"
                    )
                seen_question_ids.add(question["id"])

        phases.append(data)

    if not phases:
        raise CampaignContentError("no campaign phase files found")

    return phases
