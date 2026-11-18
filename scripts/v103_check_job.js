// run in browser context via agent-browser eval with file? Simpler: check via API
const r = await fetch("/api/v1/jobs?page=1&page_size=5").then(x => x.json());
const job = r.items?.[0];
return JSON.stringify({
  title: job?.title, br: job?.bill_rate, gh: job?.guaranteed_hours,
  ot: job?.overtime_rate, oncall: job?.oncall_rate, holiday: job?.holiday_rate,
  end: job?.end_date, start: job?.start_date, duration: job?.duration, type: job?.employment_type,
});
