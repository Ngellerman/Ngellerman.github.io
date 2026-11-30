// Scrollable document reader: shows "Page N / total" for the page nearest the top of the frame.
(function () {
  document.querySelectorAll('[data-doc-reader]').forEach((root) => {
    const scroller = root.querySelector('.doc-scroll');
    const count = root.querySelector('.doc-count');
    const pages = Array.from(scroller.querySelectorAll('.doc-page'));
    if (!pages.length || !count) return;

    let queued = false;
    function update() {
      queued = false;
      const top = scroller.getBoundingClientRect().top + scroller.clientHeight * 0.3;
      let current = 0;
      pages.forEach((p, i) => { if (p.getBoundingClientRect().top <= top) current = i; });
      count.textContent = `Page ${current + 1} / ${pages.length}`;
    }
    scroller.addEventListener('scroll', () => {
      if (!queued) { queued = true; requestAnimationFrame(update); }
    }, { passive: true });
    update();
  });
})();
