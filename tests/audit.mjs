// Is every control on screen really there? Catches what a click test misses:
// invisible buttons, buttons lying over other ones, things pushed off screen.

/** `scope` is the CSS selector of the layer on top. Returns a list of problems. */
export async function audit(page, scope = '#screen') {
  await page.waitForTimeout(450); // let entry animations finish
  // a busy machine starts them late: also wait until every one that ends has ended
  await page.evaluate((selector) => {
    const running = document.querySelector(selector)?.getAnimations({ subtree: true }) ?? [];
    const ending = running.filter((a) => a.effect.getComputedTiming().endTime !== Infinity);
    return Promise.race([Promise.allSettled(ending.map((a) => a.finished)), new Promise((done) => setTimeout(done, 5000))]);
  }, scope);
  return page.evaluate((selector) => {
    const root = document.querySelector(selector);
    if (!root) return [`nothing matches ${selector}`];
    const problems = [];
    for (const el of root.querySelectorAll('button, input, summary')) {
      // not shown at all, on purpose
      if (!el.getClientRects().length || (el.tagName !== 'SUMMARY' && el.closest('details:not([open])'))) continue;
      const label = (el.getAttribute('aria-label') || el.textContent || el.getAttribute('type') || el.tagName).trim().slice(0, 40);
      let opacity = 1;
      for (let e = el; e; e = e.parentElement) opacity *= Number(getComputedStyle(e).opacity);
      if (!el.disabled && opacity < 0.3) problems.push(`invisible: ${label}`);
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      const r = el.getBoundingClientRect();
      if (r.width > innerWidth * 0.95 && r.height > innerHeight * 0.5) problems.push(`covers the screen: ${label}`);
      if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) problems.push(`off screen: ${label}`);
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (hit !== el && !el.contains(hit)) problems.push(`covered: ${label} (by ${hit?.className || hit?.tagName})`);
    }
    for (const box of root.querySelectorAll('.panel, .panel-body')) {
      if (box.scrollWidth > box.clientWidth + 1) problems.push(`scrolls sideways: ${box.className}`);
    }
    for (const body of root.querySelectorAll('.panel-body')) body.scrollTop = 0;
    return problems;
  }, scope);
}
