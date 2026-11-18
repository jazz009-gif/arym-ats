#!/usr/bin/env python3
"""v105 fixup — truncate the FileFeedDialog leftovers at the tail of admin-views.tsx."""
P = "/home/z/my-project/src/components/ats/admin-views.tsx"

with open(P, "r", encoding="utf-8") as f:
    src = f.read()

marker = "/* ==================================================================== */\n\n  client,\n  clientLabel,"
i = src.index(marker)
src = src[:i].rstrip() + "\n"

with open(P, "w", encoding="utf-8") as f:
    f.write(src)

print("tail truncated at", i)
