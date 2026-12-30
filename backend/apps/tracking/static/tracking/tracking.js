// Charts: the value under the pointer, or with the arrow keys.
for (const plot of document.querySelectorAll('[data-chart]')) {
  const points = JSON.parse(plot.querySelector('script').textContent);
  const cross = plot.querySelector('.tk-cross');
  const dot = plot.querySelector('.tk-dot');
  const tip = plot.querySelector('.tk-tip');
  let at = points.length - 1;
  const show = (i) => {
    at = Math.max(0, Math.min(points.length - 1, i));
    const [x, y, label, text] = points[at];
    cross.setAttribute('x1', x);
    cross.setAttribute('x2', x);
    cross.removeAttribute('hidden');
    const value = document.createElement('b');
    value.textContent = text;
    tip.replaceChildren(value, label);
    tip.hidden = dot.hidden = false;
    const half = tip.offsetWidth / 2, wide = plot.clientWidth, left = (x / 560) * wide;
    dot.style.left = `${left}px`;
    dot.style.top = `${(y / 150) * plot.clientHeight}px`;
    tip.style.left = `${Math.max(half, Math.min(wide - half, left))}px`;
  };
  const hide = () => { tip.hidden = dot.hidden = true; cross.setAttribute('hidden', ''); };
  plot.addEventListener('pointermove', (e) => {
    const box = plot.getBoundingClientRect(), x = ((e.clientX - box.left) / box.width) * 560;
    let best = 0;
    points.forEach((p, i) => { if (Math.abs(p[0] - x) < Math.abs(points[best][0] - x)) best = i; });
    show(best);
  });
  plot.addEventListener('pointerleave', hide);
  plot.addEventListener('focus', () => show(at));
  plot.addEventListener('blur', hide);
  plot.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (step) { e.preventDefault(); show(at + step); }
  });
}

// 24 hours or 7 days.
const ranges = document.querySelectorAll('[data-range]');
for (const button of ranges) {
  button.addEventListener('click', () => {
    for (const b of ranges) b.setAttribute('aria-pressed', String(b === button));
    for (const pane of document.querySelectorAll('[data-pane]')) pane.hidden = pane.dataset.pane !== button.dataset.range;
  });
}

// The menu marks the section being read.
const links = [...document.querySelectorAll('.tk-nav a')];
const places = links.map((a) => document.querySelector(a.hash));
const mark = () => {
  let on = 0;
  places.forEach((p, i) => { if (p.getBoundingClientRect().top < 140) on = i; });
  if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4 && window.scrollY > 0) on = links.length - 1;
  links.forEach((a, i) => {
    if (i === on) a.setAttribute('aria-current', 'true');
    else a.removeAttribute('aria-current');
  });
};
addEventListener('scroll', mark, { passive: true });
mark();

// Studios: find and sort.
const table = document.querySelector('[data-sortable]');
const body = table.tBodies[0];
document.querySelector('[data-find]').addEventListener('input', (e) => {
  const words = e.target.value.trim().toLowerCase();
  let found = 0;
  for (const row of body.rows) {
    const text = [...row.cells].slice(0, 3).map((c) => c.textContent).join(' ').toLowerCase();
    row.hidden = !text.includes(words);
    if (!row.hidden) found += 1;
  }
  document.querySelector('[data-none]').hidden = found > 0;
});
const heads = [...table.tHead.rows[0].cells];
heads.forEach((head, column) => {
  const number = head.classList.contains('n');
  head.querySelector('button').addEventListener('click', () => {
    const before = head.getAttribute('aria-sort');
    const down = before ? before === 'ascending' : number;
    for (const h of heads) h.removeAttribute('aria-sort');
    head.setAttribute('aria-sort', down ? 'descending' : 'ascending');
    const value = (row) => row.cells[column].dataset.v;
    const order = (a, b) => (number ? value(a) - value(b) : value(a).localeCompare(value(b)));
    body.append(...[...body.rows].sort((a, b) => (down ? order(b, a) : order(a, b))));
  });
});

// Measure now: wait for the result here instead of asking for a reload. Without JavaScript the
// form still works and the page says when to reload.
const form = document.querySelector('[data-measure]');
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const button = form.querySelector('button');
  const status = document.querySelector('[data-status]');
  const before = document.querySelector('.tk').dataset.measured;
  const say = (text) => { status.textContent = text; status.hidden = false; };
  button.disabled = true;
  say('Measuring the server, database and stored files. This page updates by itself.');
  try {
    const sent = await fetch(location.pathname, { method: 'POST', body: new FormData(form) });
    if (!sent.ok) throw new Error();
    for (let i = 0; i < 20; i += 1) {
      await new Promise((done) => { setTimeout(done, 3000); });
      const page = await (await fetch(location.pathname)).text();
      const now = new DOMParser().parseFromString(page, 'text/html').querySelector('.tk')?.dataset.measured;
      if (now && now !== before) { location.reload(); return; }
    }
    say('Still measuring. If nothing changes in a few minutes, check that the background worker is running.');
  } catch {
    say('The measurement could not be started. Reload the page and try again.');
  }
  button.disabled = false;
});
