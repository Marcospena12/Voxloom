import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services.campaign import (
    QUESTIONS_PER_TASK,
    TASKS_PER_PHASE,
    CampaignContentError,
    load_phases,
    validate_phase,
)

client = TestClient(app)


def _question(question_id: str) -> dict:
    return {
        "id": question_id,
        "prompt": "What do you do in the morning?",
        "target": "I ...",
        "model_answer": "I wake up early.",
        "hint_pt": "Use o presente simples.",
    }


def _task(task_id: str) -> dict:
    return {
        "id": task_id,
        "title": "Task",
        "grammar": "Present simple",
        "intro_pt": "Intro",
        "questions": [
            _question(f"{task_id}-q-{index}") for index in range(QUESTIONS_PER_TASK)
        ],
    }


def _phase(phase_id: str = "phase-01", task_count: int = TASKS_PER_PHASE) -> dict:
    return {
        "id": phase_id,
        "title": "Phase",
        "grammar": "Present simple",
        "intro_pt": "Intro",
        "tasks": [_task(f"task-{index}") for index in range(task_count)],
    }


def test_load_phases_reads_and_validates_content():
    phases = load_phases()
    assert [phase["id"] for phase in phases] == ["phase-01", "phase-02"]


def test_phase_one_has_five_tasks_with_eight_questions():
    phase = load_phases()[0]
    assert len(phase["tasks"]) == TASKS_PER_PHASE
    for task in phase["tasks"]:
        assert len(task["questions"]) == QUESTIONS_PER_TASK
        for question in task["questions"]:
            for field in ("id", "prompt", "target", "model_answer", "hint_pt"):
                assert question[field].strip()


def test_phase_two_is_a_test_with_one_task():
    phase = load_phases()[1]
    assert phase.get("is_test") is True
    assert len(phase["tasks"]) == 1
    assert len(phase["tasks"][0]["questions"]) == QUESTIONS_PER_TASK


def test_question_ids_are_unique_across_campaign():
    ids = [
        question["id"]
        for phase in load_phases()
        for task in phase["tasks"]
        for question in task["questions"]
    ]
    assert len(ids) == len(set(ids))


def test_campaign_phases_endpoint_returns_all_phases():
    response = client.get("/api/campaign/phases")
    assert response.status_code == 200
    data = response.json()
    assert len(data["phases"]) == 2
    assert data["phases"][0]["id"] == "phase-01"


def test_validate_phase_rejects_missing_questions():
    phase = _phase()
    phase["tasks"][0]["questions"] = phase["tasks"][0]["questions"][:-1]
    with pytest.raises(CampaignContentError, match="expected 8 questions"):
        validate_phase(phase)


def test_validate_phase_rejects_duplicate_question_ids():
    phase = _phase()
    phase["tasks"][1]["questions"][0]["id"] = phase["tasks"][0]["questions"][0]["id"]
    with pytest.raises(CampaignContentError, match="duplicate question id"):
        validate_phase(phase)


def test_validate_phase_rejects_wrong_task_count():
    phase = _phase(task_count=TASKS_PER_PHASE - 1)
    with pytest.raises(CampaignContentError, match="expected 5 tasks"):
        validate_phase(phase)


def test_validate_phase_rejects_empty_fields():
    phase = _phase()
    phase["tasks"][0]["questions"][0]["model_answer"] = "  "
    with pytest.raises(CampaignContentError, match="model_answer"):
        validate_phase(phase)
