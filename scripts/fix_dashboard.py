#!/usr/bin/env python3
"""Surgical cleanup of dashboard.tsx — remove the inlined Task+AI logic
(now extracted into task-ai-panel.tsx) and drop in <TaskAiPanel />."""

import re

PATH = "/home/z/my-project/src/components/ats/dashboard.tsx"
with open(PATH) as f:
    lines = f.readlines()

def find(pred, start=0):
    for i in range(start, len(lines)):
        if pred(lines[i]):
            return i
    raise SystemExit(f"marker not found after line {start}")

# --- 1) Remove the action functions + derived consts (from the
#        "Task expansion" comment through the actionItems const) ---
start = find(lambda l: l.startswith("  // Task expansion"))
end = find(lambda l: l.startswith("  const actionItems = visibleGroups.reduce"), start)
del lines[start:end + 1]

# --- 2) Replace the whole Task+AI Card JSX with the shared panel ---
start = find(lambda l: "{/* Task (60%) + AI recommendations (40%) */}" in l)
# the card closes at the first line that is exactly "      </Card>\n" at this level
end = find(lambda l: l.rstrip() == "      </Card>", start)
panel = (
    "      {/* Task (60%) + AI recommendations (40%) — shared panel, also used by the manager team dashboard */}\n"
    "      <TaskAiPanel\n"
    "        taskGroups={data.task_groups}\n"
    "        initialInsights={data.ai_recommendations || []}\n"
    "        dailyLogs={data.daily_logs || []}\n"
    "        aiOpportunities={data.ai_opportunities || []}\n"
    "        ignoredInsights={data.ignored_insights || []}\n"
    "        onReload={reload}\n"
    "      />\n"
)
lines[start:end + 1] = [panel]

with open(PATH, "w") as f:
    f.writelines(lines)
print("done — cleaned dashboard.tsx")
