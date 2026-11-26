# ARYM ATS — **ARYM Bench** (Freelancer Recruiter Network) — Spec v1

**Date:** 26-Nov-2026 · **Owner:** Mohmmad Sarim · **Status:** ✅ FINAL v1 — naam **ARYM Bench** confirmed; Network-Only plan hataya; pehla network abhi OPEN (BrajVista option pending)

---

## 1. Ek line me

Agency ki ATS ke andar hi ek **built-in freelance bench** — freelance recruiters agency ke naam/subdomain se login karke wo jobs dekh sakte hain jo agency khud nahi bhar pa rahi, candidates submit karte hain, aur agencies is network access ke paise deti hain.

## 2. Ye idea market me PROVEN hai (naya risk nahi)

- **NPAworldwide** — 1956 se chal raha split-fee recruiting network; members average **750% ROI** on membership. Model 70 saal se zinda hai. ([npaworldwide.com](https://npaworldwide.com/))
- **Paraform** (US) — recruiter marketplace jahan freelance recruiters roles uthate hain, placement fee **$18K–30K**, recruiter ko ~80% of 25% milta hai. Hot model, par ye companies ke liye hai — agencies ke ATS ke andar nahi. ([pin.com roundup](https://www.pin.com/blog/freelance-recruiting-platforms))
- **Koi ATS $49–99 flat me ye built-in nahi deta** — Bullhorn/Ceipal/Crelate/Vars Health me split network nahi hai (Loxo me sirf US-price wale groups hain).
- → **Uniqueness story FINAL (naam confirmed — ARYM Bench): "The ATS with a built-in freelance bench."** Ye wahi cheez hai jo tujhe lag rahi thi ki missing hai.

## 3. Roles — kisko kya dikhega

| Role | Kya kar sakta hai | Kya NAHI dekh sakta |
|---|---|---|
| Agency Manager (existing) | Job post + unfilled job pe **"Network" toggle**, freelancer invite, submissions Accept/Reject, split % set | — |
| Agency Recruiter (existing) | Sab kuch pehle jaisa | — |
| **Freelance Recruiter — "ARYM Bench" (NAYA)** | Agency subdomain se login → sirf **network-shared jobs** dekhe (title, desc, salary band, commission) → candidate submit kare → apne submissions ka status dekhe | Agency ki internal pipeline ❌ · dusre freelancers ke submissions ❌ · sensitive vault ka raw data ❌ (candidate ka SSN/DOB wo kabhi bhejta hi nahi) |

**Candidate data ka rule (sabse important):** candidate hamesha **agency ke org me** rehta hai; freelancer sirf "source" record hota hai. Tenant isolation **break nahi hoti** — isse cross-org data leak ka pura sawal v1 me khatam.

## 4. Flow (v1)

1. Manager job ko **Network-visible** mark karta hai (jo bharte nahi wo).
2. Manager email se freelancer **invite** karta hai → freelancer account usi org ke under banta hai (role = `freelancer`).
3. Freelancer login (agency subdomain, jaise `acme.arym.app`) → shared jobs → **submit candidate** (resume + basic fields only).
4. Agency **Accept/Reject** — Accept hua to candidate pipeline me, **split % + fee agreement** record.
5. **Deal sheet me "Split" row** — agency share vs freelancer share; placement pe dono ko clear.
6. **Paisa OFF-platform:** agency freelancer ko seedha pay karti hai; ARYM sirf ledger rakhta hai. (Wajah: Paddle marketplace payouts nahi karta, Stripe Connect India-blocked — payout engine v2 tak nahi.)

## 5. Pricing (tere idea ko structure diya)

| Plan | Kya milega | Price |
|---|---|---|
| **Freelancer** | Unlimited network jobs pe apply (supply side free — ye acquisition channel bhi hai: har freelancer 1+ agency la sakta hai) | **FREE** |
| **Starter** | ATS core + 2 freelancer seats + **3 network-job posts/mo** | $49/mo |
| **Pro** | ATS + unlimited* freelancer seats + **10 posts/mo** + split tracking | $99/mo |
| Extra post credits | Add-on | $19 / 10 posts |

*fair-use. **Note (26-Nov, Sarim ka decision):** Network-Only $29 plan **HATAYA gaya** — network access ab sirf Starter/Pro plans ke andar milega. **Note:** v1 me custom domain per agency NAHI — subdomain (`agency.arym.app`); custom vanity domain v1.5 me.

## 6. Kya v1 me NAHI hai (scope discipline — ye finalize ka hissa hai)

- ❌ Public open marketplace (koi bhi freelancer kisi bhi job pe) — **v2**, 10+ agencies hone pe
- ❌ Agency-to-agency split (NPA style) — v2
- ❌ Payout engine (platform se paisa bhejna) — v2/v3
- ❌ E-sign contracts, background checks — nahi
- ❌ Freelancer ka multi-agency dashboard — v2 (v1 me freelancer ek hi agency se attached)

## 7. Technical mapping — rewrite NAHI, extension hai

- RBAC me naya role `freelancer` (roles already org-scoped hain)
- Job table me `network_visible` flag; posting credits = **existing entitlements/billing system**
- Submission flow already hai — sirf `source=freelancer` + `split_pct` fields add
- Login: existing JWT auth; freelancer = restricted org member (compat router additive pattern hi)
- Sensitive vault untouched — freelancer ko data bhejta hi nahi
- Estimate: **~2–3 build sessions**, 55 tests green rehna zaroori (CI pehle se ye guard karta hai)

## 8. Build order (current roadmap ke saath sync)

1. **Pehle** pending compat surfaces (deal sheets, packets PDF, console) — core ATS demo-complete
2. **Phir** Freelancer Network v1 (ye spec)
3. **Phir** owner values → VPS deploy → 08 security checklist
4. **Pilot pitch ab strong hai:** "ATS + built-in bench" — aur **cold-start ka sabse strong option: tera apna BrajVista freelance bench** (abhi OPEN — tu confirm karega tab pehla network banega; confirm na kiya to design partners ke apne freelancers se start hoga).

## 9. Risks & mitigation

| Risk | Mitigation |
|---|---|
| Cold start (jobs nahi → freelancers nahi) | CLOSED network start — apna bench + 2–3 design partner agencies |
| Candidate ownership dispute | Submission = timestamped claim record + split % likha hua + terms me clear rule |
| Freelancer quality | Invite-only v1; agency har submission approve karta hai |
| Legal (freelancer = contractor) | Agreement template agency degi; ARYM legal advice nahi — disclaimer UI me |

## 10. Decisions — 26-Nov ko Sarim ne final kiya

1. ❌ **Network-Only plan ($29)** — NAHI rakhna. Network access ab sirf **Starter $49 / Pro $99** ke andar.
2. ⏸️ **Pehla network (BrajVista bench)** — **abhi OPEN**; pilot ke waqt decide hoga (spec Section 8 me dono raaste likhe hain).
3. ✅ **Feature ka naam: ARYM Bench** — CONFIRMED.
4. ✅ **Prices final:** Freelancer FREE · Starter $49 · Pro $99 ($29 wala plan removed).

---

*Sources: npaworldwide.com (model + ROI), pin.com/blog/freelance-recruiting-platforms (Paraform economics), glozo.com/blog/paraform-economics — sab 26-Nov-2026 ko check kiye. Pricing benchmarks: ARYM_SaaS_Market_Reality_Check.md (18-Nov).*
