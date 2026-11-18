// v103 dialog scroll check — run via agent-browser eval as one-liner
const dlg = [...document.querySelectorAll('[data-slot=dialog-content]')].pop();
const close = dlg.querySelector('[data-slot=dialog-close]');
const footer = dlg.querySelector('[data-slot=dialog-footer]');
const before = {
  close: close.getBoundingClientRect().x,
  footerBtn: footer?.querySelector('button')?.getBoundingClientRect().x,
};
const mid = [...dlg.querySelectorAll('div')].find(d => d.className.includes('overflow-y-auto'));
mid.scrollLeft = 400;
await new Promise(r => setTimeout(r, 300));
const after = {
  close: close.getBoundingClientRect().x,
  footerBtn: footer?.querySelector('button')?.getBoundingClientRect().x,
  midScrollLeft: mid.scrollLeft,
  dlgOverflow: getComputedStyle(dlg).overflow,
  contentScrolled: mid.scrollWidth > mid.clientWidth,
};
return JSON.stringify({ before, after, fixed: before.close === after.close && before.footerBtn === after.footerBtn });
