"""Default Agent task executor — Sprint 5-B gap fill.

Shorts generation and timeline render already run on their own pipelines.
Agent planner tasks are analysis/orchestration records; they must not start
a second Brain or video pipeline.
"""

from __future__ import annotations

import logging

from app.models.agent_schemas import AgentTaskSchema

logger = logging.getLogger(__name__)


def default_agent_task_executor(task: AgentTaskSchema) -> None:
    """Acknowledge queued Agent tasks without duplicating product work.

    Tests may set metadata.simulate_failure to exercise retry; that path is
    preserved here so wiring set_executor does not break them.
    """
    if task.metadata.get("simulate_failure") and task.retry_count == 0:
        raise RuntimeError(task.metadata.get("failure_message", "Simulated task failure"))

    kind = str(task.metadata.get("kind") or "planner")
    logger.info(
        "Agent task has no product side effect (%s): %s project=%s",
        kind,
        task.title,
        task.project_id,
    )
