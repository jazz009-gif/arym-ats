#!/usr/bin/env python3
"""v105 — splice the new SuperClients region into super-admin-views.tsx.

Replaces the span [ "export function SuperClients() {" .. just before the
"/* 3. ORG ADMINS" separator ] with:
  scripts/v105-region-1.tsx  (notification center + FileImportDialog)
+ scripts/v105-region-2.tsx  (shared SuperClientCard)
+ scripts/v105-region-3.tsx  (SuperClients retained + OrganisationConsole)
"""
import re
import sys

MAIN = "/home/z/my-project/src/components/ats/super-admin-views.tsx"
PARTS = [
    "/home/z/my-project/scripts/v105-region-1.tsx",
    "/home/z/my-project/scripts/v105-region-2.tsx",
    "/home/z/my-project/scripts/v105-region-3.tsx",
]

START = "export function SuperClients() {"
END = "/* 3. ORG ADMINS"

with open(MAIN, "r", encoding="utf-8") as f:
    src = f.read()

start = src.index(START)
# the END separator appears inside the old function region only ONCE after start
end = src.index(END, start)
# back up to the start of the separator comment line ("/* ---..." line preceding END line)
line_start = src.rfind("/* ------------------------------------------------------------------ */", start, end)

new_block = ""
for p in PARTS:
    with open(p, "r", encoding="utf-8") as f:
        new_block += f.read().rstrip() + "\n\n"

# keep the separator + everything from `end` onward intact
out = src[:start] + new_block + src[line_start:]

with open(MAIN, "w", encoding="utf-8") as f:
    f.write(out)

print(f"spliced: removed {end - start} chars, inserted {len(new_block)} chars")

# ---- import fixes -------------------------------------------------
with open(MAIN, "r", encoding="utf-8") as f:
    src = f.read()

# 1. react: add useRef
if "useRef" not in src.split("\n")[24:40][0]:
    src = src.replace(
        'import { useCallback, useEffect, useState } from "react";',
        'import { useCallback, useEffect, useRef, useState } from "react";',
        1,
    )

# 2. icons: add ArrowLeft / Check / Sparkles / Upload to the lucide import
icon_block = re.search(r"import \{[^}]*Activity[^}]*\} from \"lucide-react\";", src)
if icon_block:
    block = icon_block.group(0)
    newblock = block
    for icon in ["ArrowLeft", "Check", "Sparkles", "Upload"]:
        if not re.search(rf"\b{icon},", newblock):
            newblock = newblock.replace("  Activity,", f"  Activity,\n  {icon} ==PLACE==", 1)
    # simpler: append before closing "}"
    newblock = block.replace("\n} from \"lucide-react\";", "".join(f"\n  {icon}," for icon in ["ArrowLeft", "Check", "Sparkles", "Upload"]) + "\n} from \"lucide-react\";")
    # drop MessageSquare (WhatsApp removed) if it is not used anywhere else
    uses = len(re.findall(r"\bMessageSquare\b", src)) - (1 if "MessageSquare," in block else 0)
    if uses == 0 and "MessageSquare," in newblock:
        newblock = newblock.replace("  MessageSquare,\n", "")
    src = src.replace(block, newblock, 1)
else:
    print("WARN: lucide icon import block not found")

# 3. jobs-excel import (after the ClientFormDialog import)
anchor = 'import { ClientFormDialog, type ClientFormValues } from "@/components/ats/client-form-dialog";'
if anchor in src and "from \"@/lib/jobs-excel\"" not in src:
    src = src.replace(
        anchor,
        anchor + "\n// v105 — the File Import test flow reuses the SHARED workbook parser + preview helpers\n"
                 'import { parseJobWorkbook, buildImportPreviewJobs, EXCEL_FIELD_OPTIONS, type ParsedJobSheet } from "@/lib/jobs-excel";',
        1,
    )

with open(MAIN, "w", encoding="utf-8") as f:
    f.write(src)

print("imports updated")
