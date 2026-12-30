// Shows a chart's value under the pointer, or with the arrow keys.
for (const plot of document.querySelectorAll('[data-chart]')) {
  const points = JSON.parse(plot.querySelector('script').textContent);
  const cross = plot.querySelector('.tk-cross');
  const tip = plot.querySelector('.tk-tip');
  let at = points.length - 1;
  const show = (i) => {
    at = Math.max(0, Math.min(points.length - 1, i));
    const [x, , label, text] = points[at];
    cross.setAttribute('x1', x);
    cross.setAttribute('x2', x);
    cross.removeAttribute('hidden');
    tip.textContent = `${text}, ${label}`;
    tip.hidden = false;
    const half = tip.offsetWidth / 2, wide = plot.clientWidth;
    tip.style.left = `${Math.max(half, Math.min(wide - half, (x / 560) * wide))}px`;
  };
  const hide = () => { tip.hidden = true; cross.setAttribute('hidden', ''); };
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
