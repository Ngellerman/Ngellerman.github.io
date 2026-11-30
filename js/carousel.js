// Image/video carousel. Works on any element with [data-carousel] that contains
// a .carousel-track of .slide figures and a .carousel-ctrl bar (see css/post.css).
// Swipe/scroll to move on touch devices; buttons, dots, and arrow keys elsewhere.
(function () {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  document.querySelectorAll('[data-carousel]').forEach((root) => {
    const track = root.querySelector('.carousel-track');
    const slides = Array.from(track.querySelectorAll('.slide'));
    const dotsWrap = root.querySelector('.carousel-dots');
    const count = root.querySelector('.carousel-count');
    const n = slides.length;
    let index = 0;

    slides.forEach((s, i) => {
      s.setAttribute('role', 'group');
      s.setAttribute('aria-roledescription', 'slide');
      s.setAttribute('aria-label', `${i + 1} of ${n}`);
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.setAttribute('aria-label', `Show slide ${i + 1}`);
      dot.addEventListener('click', () => go(i));
      dotsWrap.appendChild(dot);
    });
    const dots = Array.from(dotsWrap.children);

    // Back / forward buttons over the photo. They duplicate the buttons below it, so they're
    // hidden from screen readers and skipped by Tab.
    [['prev', '←', -1], ['next', '→', 1]].forEach(([cls, glyph, step]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `carousel-nav ${cls}`;
      b.textContent = glyph;
      b.tabIndex = -1;
      b.setAttribute('aria-hidden', 'true');
      b.addEventListener('click', () => go(index + step));
      root.appendChild(b);
    });
    // Center them on the photo, not the photo plus caption.
    const media = slides[0].querySelector('.slide-media');
    if (media) {
      const setH = () => root.style.setProperty('--media-h', `${media.offsetHeight}px`);
      new ResizeObserver(setH).observe(media);
      setH();
    }

    function go(i) {
      i = (i + n) % n;
      track.scrollTo({ left: slides[i].offsetLeft, behavior: reduce ? 'auto' : 'smooth' });
    }

    function setActive(i) {
      index = i;
      dots.forEach((d, j) => d.setAttribute('aria-current', j === i ? 'true' : 'false'));
      count.textContent = `${String(i + 1).padStart(2, '0')} / ${String(n).padStart(2, '0')}`;
      // Pause any video that has scrolled out of view.
      slides.forEach((s, j) => { if (j !== i) s.querySelectorAll('video').forEach((v) => v.pause()); });
    }

    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => { if (e.isIntersecting) setActive(slides.indexOf(e.target)); });
    }, { root: track, threshold: 0.6 });
    slides.forEach((s) => io.observe(s));

    root.querySelector('[data-prev]').addEventListener('click', () => go(index - 1));
    root.querySelector('[data-next]').addEventListener('click', () => go(index + 1));
    root.addEventListener('keydown', (e) => {
      if (e.target.closest('video')) return; // let video controls use the arrow keys
      if (e.key === 'ArrowLeft') { e.preventDefault(); go(index - 1); }
      if (e.key === 'ArrowRight') { e.preventDefault(); go(index + 1); }
    });

    setActive(0);
  });
})();
