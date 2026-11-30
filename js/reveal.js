// Fade elements marked [data-reveal] in as they scroll into view.
// The <head> adds .reveal-ready to <html> first (unless the visitor prefers reduced motion);
// without that class, nothing is hidden, so the page still works if this script fails.
(function () {
  const root = document.documentElement;
  if (!root.classList.contains('reveal-ready')) return;

  const io = new IntersectionObserver((entries) => {
    // Stagger items that appear together (e.g. two cards side by side).
    entries.filter((e) => e.isIntersecting).forEach((e, i) => {
      e.target.style.setProperty('--reveal-delay', `${i * 90}ms`);
      e.target.classList.add('is-visible');
      io.unobserve(e.target);
    });
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });

  document.querySelectorAll('[data-reveal]').forEach((el) => io.observe(el));

  // Safety net: if anything is still hidden after 3 s (e.g. printing, odd browsers), show it.
  setTimeout(() => {
    document.querySelectorAll('[data-reveal]:not(.is-visible)').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.top < window.innerHeight) el.classList.add('is-visible');
    });
  }, 3000);
})();
