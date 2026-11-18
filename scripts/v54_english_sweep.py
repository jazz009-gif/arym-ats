#!/usr/bin/env python3
"""v54 — replace every remaining Hinglish comment / visible string with English.
Each replacement asserts exactly-once unless noted, so nothing silently misses."""

BASE = "/home/z/my-project/src"

def apply(path, pairs):
    p = f"{BASE}/{path}" if not path.startswith("/") else path
    src = open(p).read()
    for old, new in pairs:
        n = src.count(old)
        if n == 0 and new in src:
            print(f"SKIP (already applied) {path}: {old[:60]}...")
            continue
        assert n == 1, f"{path}: expected 1 occurrence, got {n} for:\n{old[:90]}..."
        src = src.replace(old, new)
    open(p, "w").write(src)
    print(f"OK {path} ({len(pairs)} replacements)")

apply("lib/mock-db.ts", [
    # bell rules header
    ('//   - only the LAST 3 DAYS are visible ("total 3 din ka dikhe bs")',
     '//   - only the LAST 3 DAYS are visible'),
    ('//   - the badge counts unread; opening the bell marks everything read ("sab gyb")',
     '//   - the badge counts unread; opening the bell marks everything read'),
    # Inactive bucket doc
    ('(no separate "Rejected by client" pill — sirf Inactive • Xd left dikhta hai). */',
     '(no separate "Rejected by client" pill — just "Inactive • Xd left"). */'),
    # pipelineViewOf
    ('/** The candidate\'s current stage list view — "jaha bhi h waha khulni h" (open the\n *  list where the candidate is NOW, never the profile). */',
     '/** The candidate\'s current stage list view — open the list where the candidate\n *  is NOW, never the profile. */'),
    # funnel team scope
    ('// v51 — team scope: manager ke liye team=1 (poori team) ya recruiter_id=<member>',
     '// v51 — team scope for the manager: team=1 (the whole team) or recruiter_id=<member>'),
    # outreach history
    ('//    never show up here: "agr kuch hua h toh bs wo dikhe")',
     '//    never show up here — only real activity does)'),
    # submitted list team scope
    ('// v51 — team scope: team=1 / recruiter_id=<member> manager ke liye',
     '// v51 — team scope for the manager: team=1 or recruiter_id=<member>'),
    # notifications endpoint rules
    ('//   - NO time window — every notification stays visible ("last 3 days hta do")',
     '//   - NO time window — every notification stays visible (the old "last 3 days" cap was removed)'),
    ('//   - YOUR OWN actions never show ("agr recruiter same recruiter h toh … na hi\n    //     notification bell me dikhe")',
     '//   - YOUR OWN actions never show (your own updates never hit your own bell)'),
    ('//     ("profile nhi … jaha h waha khulni h") + `q` = the name to search there',
     '//     (never the profile) + `q` = the name to search there'),
    ('// funnel-add → the funnel page itself ("clik krne pr dashboard ke funnel\n          // me khule"); notes → the candidate\'s current stage list ("jaha bhi h waha\n          // khulni h"); submission / stage / extension / withdraw (internally sub,',
     '// funnel-add → the funnel page itself; notes → the candidate\'s current stage\n          // list; submission / stage / extension / withdraw (internally sub,'),
    ('// candidate searched ("submitted me wo candidate search krke do")',
     '// candidate searched'),
    ('// Opening the bell = everything read ("notifications gyb ho jaye jese hi\n    // notification bell ko click krta hu — saari ki saari")',
     '// Opening the bell = everything read at once'),
    # manager dashboard endpoint
    ('// v49 — funnel card sub-stats + assigned clients (tasks se pehle dikhta hai)',
     '// v49 — funnel card sub-stats + assigned clients (shown before the tasks panel)'),
    # jobs list pinned order
    ('// "jo jo assign ki gyi h wo top pr dikhai jese open, closed, ya hold pr ho"',
     '// "every job assigned to me sits on top — open, closed or hold"'),
])

apply("lib/api-client.ts", [
    ('// /notifications — GET the 3-day feed; POST read-all = the bell opening\n    // ("notifications gyb ho jaye jese hi bell click — saari ki saari")',
     '// /notifications — GET the feed; POST read-all = the bell opening (marks all read)'),
])

apply("app/api/ai/candidate-recommendations/route.ts", [
    (' * INTERNAL: the recruiter never sees which one answered ("recruiter ko na pta chale").',
     ' * INTERNAL: the recruiter never sees which one answered.'),
    ('// 2 — the float question ("pooch ki koi specialty me float lregi")',
     '// 2 — the float question (ask whether they would take a float in any specialty)'),
])

apply("components/ats/submitted-list.tsx", [
    ('//      The user: "rn ke liye color, allied ke liye color — stages ke according color mat daal."',
     '//      Rows are tinted by PROFESSION (RN / Allied), never by stage.'),
    ('{/* v52 teamMode — Recruiter chips REPLACE the stage filters\n              ("funnel status wo sab hta de... uske badle recruiters ke naam") */}',
     '{/* v52 teamMode — Recruiter chips REPLACE the stage filters (per request) */}'),
])

apply("components/ats/onboarding-list.tsx", [
    ('//      as the Funnel & Submitted lists). The user: "onboarding me same green krde",\n//      "stages ke according row color nahi".',
     '//      as the Funnel & Submitted lists) — rows are never tinted by stage.'),
    ('{/* v52 teamMode — Recruiter chips REPLACE the stage filters\n              ("funnel status wo sab hta de... uske badle recruiters ke naam") */}',
     '{/* v52 teamMode — Recruiter chips REPLACE the stage filters (per request) */}'),
])

apply("components/ats/placement-list.tsx", [
    ('inside the title + back-to-dashboard header row (the user: box chhota kro). */}',
     'inside the title + back-to-dashboard header row (compact, per request). */}'),
    ('{/* v52 teamMode — Recruiter chips REPLACE the stage filters\n              ("funnel status wo sab hta de... uske badle recruiters ke naam") */}',
     '{/* v52 teamMode — Recruiter chips REPLACE the stage filters (per request) */}'),
])

apply("components/ats/manager-dashboard.tsx", [
    ('// v53 — "whole team jaha likha h waha number dikha total recruiters ka":\n  // the text under each stage label now shows the team\'s recruiter COUNT',
     '// v53 — the text under each stage label shows the team\'s recruiter COUNT\n  // (in the spot where "Whole Team" used to be)'),
    ('// v53 — recruiters in a stage box: MAX 6 names, biggest pipeline first\n  // ("jiske funnel me sabse zda candidate h wo dikhe"); a bigger team\'s remaining\n  // recruiters are visible on the stage page the box opens.',
     '// v53 — recruiters in a stage box: MAX 6 names, biggest pipeline first; a\n  // bigger team\'s remaining recruiters are visible on the stage page the box opens.'),
])

apply("components/ats/jobs-list.tsx", [
    ('Upload an Excel sheet — every row becomes a job — ya phir manually add karo.',
     'Upload an Excel sheet — every row becomes a job — or add one manually.'),
])

apply("components/ats/my-team.tsx", [
    (' *  - Card header: sirf NUMBERS — funnel / submitted / onboarding / placement\n *    ("bs number dikha, expand me show mt kr q ki wo already dashboard me dekh sakta h").\n *  - Expand: the recruiter\'s ACTIVITY — aaj/week/month kitne submit kiye, funnel me\n *    kitne dale, GM%, calls / SMS / emails / notes, dealsheets (+ a few extras)\n *    with a DAILY / WEEKLY / MONTHLY toggle.\n *  - NO job assignment here ("job assignment wala hta do") — assigning happens\n *    from the Jobs list ("Assign to recruiters" button).',
     ' *  - Card header: NUMBERS ONLY — funnel / submitted / onboarding / placement\n *    (the drill-down lives on the dashboard, so the header stays numbers-only).\n *  - Expand: the recruiter\'s ACTIVITY — submissions this day/week/month, funnel\n *    adds, GM%, calls / SMS / emails / notes, dealsheets (+ a few extras)\n *    with a DAILY / WEEKLY / MONTHLY toggle.\n *  - NO job assignment here (removed by request) — assigning happens\n *    from the Jobs list ("Assign to recruiters" button).'),
    ('Har recruiter ke numbers upar, expand karo to poori activity — daily, weekly ya monthly',
     'Each recruiter\'s numbers up top — expand for the full activity: daily, weekly or monthly'),
])

apply("components/ats/job-form.tsx", [
    (' *   Job Type* → Profession dropdown → Specialty → Shift (TIME likho + AM/PM\n *   dropdown — koi shift-dropdown nahi) → Clients (add-more option, VMS\n *   hata diya) → Client ID (random number example) → Facility name →\n *   Country → State → City → Zipcode (sab TYPED) → Guaranteed Hours + BR\n *   (bas) → Duration* → Start date → Status (Open / Hold / Closed).\n * Required Experience & Required Skills REMOVED. Weekly Pay REMOVED (deal\n * sheet se aata hai).\n * Edit mode: /job-edit?id=… opens the SAME form pre-filled ("edit dabane pr\n * add job wala page khule jaha pr already jobs ki details entered ho").',
     ' *   Job Type* → Profession dropdown → Specialty → Shift (type the time + AM/PM\n *   dropdown — no separate shift dropdown) → Clients (type + add-more option,\n *   the VMS dropdown was removed) → Client ID (random number example) →\n *   Facility name → Country → State → City → Zipcode (all typed) →\n *   Guaranteed Hours + BR → Duration* → Start date → Status (Open / Hold / Closed).\n * Required Experience & Required Skills REMOVED. Weekly Pay REMOVED (it comes\n * from the deal sheet).\n * Edit mode: /job-edit?id=… opens the SAME form pre-filled (edit opens the\n * add-job page with the job\'s details already entered).'),
    ('{/* Clients — likho + add-more option (VMS dropdown hata diya) */}',
     '{/* Clients — type a name + add-more option (the VMS dropdown was removed) */}'),
])

apply("components/ats/candidate-form.tsx", [
    ('// v48 — managers get the visibility picker (Everyone / Sirf meri team)',
     '// v48 — managers get the visibility picker (Everyone / Only my team)'),
    ('<span className="block text-sm font-semibold text-slate-800">Sirf meri team</span>',
     '<span className="block text-sm font-semibold text-slate-800">Only my team</span>'),
])

apply("components/ats/funnel-list.tsx", [
    ('/** Funnel timings run on fixed defaults — the day-settings live with the admin now\n *  (the user: "10 days wali setting nahi chahiye, wo sab admin se poochenge"), so\n *  there is NO gear on this page anymore. */',
     '/** Funnel timings run on fixed defaults — the day-settings moved to the admin\n *  area, so there is NO gear on this page anymore. */'),
    ('// Search — prefilled when redirected from the bell ("kisi ne note dala h toh uss\n  // candidate ko nayi screen pr funnel me kholkhr do jaha bhi h")',
     '// Search — prefilled when redirected from the bell (open the candidate\'s\n  // current list with their name already searched)'),
    ('{/* v52 teamMode — Recruiter chips REPLACE the funnel-status + contacted-via\n              filters ("funnel status wo sab hta de... uske badle recruiters ke naam") */}',
     '{/* v52 teamMode — Recruiter chips REPLACE the funnel-status + contacted-via\n              filters (per request) */}'),
    ('being placed / in onboarding: terminated / completed placement\n                                AND rejected by client / ghosted / backed out. Shows only\n                                "Inactive • Xd left" (no dates, no reason — the user: "rejected\n                                by client alag se nahi, bas inactive me daal, timing mat dikha").\n                                Ended placements click through to the Placement page. */}',
     'being placed / in onboarding: terminated / completed placement\n                                AND rejected by client / ghosted / backed out. Shows only\n                                "Inactive • Xd left" (no dates, no reason — one Inactive\n                                bucket for every ended case).\n                                Ended placements click through to the Placement page. */}'),
])

apply("components/ats/candidate-expanded-row.tsx", [
    ('the responded/activities area — "Inactive • Xd left", no dates (the user:\n            "responses me Inactive dikha"). */}',
     'the responded/activities area — "Inactive • Xd left", no dates. */}'),
])

apply("components/ats/app-shell.tsx", [
    ('// recruiter — exactly the same views, koi faltu change nahi.',
     '// recruiter — exactly the same views, no extra changes.'),
])

print("ALL SWEEP REPLACEMENTS APPLIED")
