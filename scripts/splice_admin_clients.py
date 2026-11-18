#!/usr/bin/env python3
"""v95 — splice the new AdminClients into admin-views.tsx (replaces lines 726-901)."""
import sys

PATH = "/home/z/my-project/src/components/ats/admin-views.tsx"
START_MARK = "export function AdminClients() {"
END_MARK = "/* ------------------------------------------------------------------ */\n/* 4. v87 — REPORTS"

with open(PATH) as f:
    lines = f.readlines()

start = next(i for i, l in enumerate(lines) if l.strip() == START_MARK)
# find the reports comment block after the function
end = next(i for i, l in enumerate(lines) if i > start and l.startswith("/* 4. v87 — REPORTS"))
# the comment block starts with the dashed line one line above
end -= 1  # include up to the line before the dashed comment opener

with open("/home/z/my-project/scripts/admin-clients-new.txt") as f:
    new_block = f.read()
if not new_block.endswith("\n"):
    new_block += "\n"

out = lines[:start] + [new_block] + lines[end:]
with open(PATH, "w") as f:
    f.writelines(out)
print(f"replaced lines {start + 1}..{end} with the new AdminClients ({len(out)} total lines)")
