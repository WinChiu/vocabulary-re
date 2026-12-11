// The keyboard can shrink and pan the visual viewport independently of layout.
export function watchKeyboardViewport() {
  const viewport = window.visualViewport;
  if (!viewport) return;
  let frame;
  let timer;
  const root = document.documentElement;
  const isEditing = () => document.activeElement?.matches(
    'input:not([type="checkbox"]):not([type="file"]):not([type="radio"]),textarea,[contenteditable="true"]',
  );
  const apply = () => {
    const layoutHeight = root.clientHeight;
    const visibleBottom = viewport.offsetTop + viewport.height;
    // Panning can bring the visible bottom back to the layout bottom while the
    // keyboard is still open. Detect the keyboard from the height alone.
    const open = viewport.scale === 1 && layoutHeight - viewport.height > 100
      && (isEditing() || root.classList.contains('keyboard-open'));
    root.classList.toggle('keyboard-open', open);
    root.style.setProperty('--keyboard-inset', open ? `${Math.max(0, layoutHeight - visibleBottom)}px` : '0px');
    if (open) {
      root.style.setProperty('--keyboard-viewport-top', `${viewport.offsetTop}px`);
      root.style.setProperty('--keyboard-viewport-height', `${viewport.height}px`);
    }
  };
  const update = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(apply);
  };
  // Sample during the focus transition in case iOS skips animation events.
  const settle = () => {
    clearInterval(timer);
    let ticks = 0;
    update();
    timer = setInterval(() => {
      update();
      if (++ticks === 20) clearInterval(timer);
    }, 150);
  };
  viewport.addEventListener('resize', update);
  viewport.addEventListener('scroll', update);
  window.addEventListener('resize', update);
  document.addEventListener('focusin', settle);
  document.addEventListener('focusout', settle);
  update();
}
