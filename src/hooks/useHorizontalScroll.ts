import { useEffect, useRef } from 'react';

/**
 * Enables desktop horizontal scrolling via vertical mouse wheel (`deltaY` -> `scrollLeft`)
 * and click-and-drag across horizontal strips, while keeping trackpad horizontal swipes
 * (`|deltaX| >= |deltaY|`) and normal clicks (< 5px drag) untouched.
 */
export function useHorizontalScroll<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth + 1) return;
      // Do not intercept native two-finger horizontal trackpad scroll
      if (Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
      if (e.deltaY === 0) return;

      const isRtl = getComputedStyle(el).direction === 'rtl';
      const maxScroll = el.scrollWidth - el.clientWidth;
      const cur = Math.abs(el.scrollLeft);
      // Allow vertical parent scroll if already at edge when scrolling further into the edge?
      // Still handle smoothly while over the horizontal bar so user can traverse comfortably.
      if (maxScroll <= 0) return;

      e.preventDefault();
      e.stopPropagation();
      const delta = e.deltaY;
      if (isRtl) {
        el.scrollLeft -= delta;
      } else {
        el.scrollLeft += delta;
      }
      void cur;
    };

    let isDown = false;
    let startX = 0;
    let startScrollLeft = 0;
    let didDrag = false;
    const DRAG_THRESHOLD = 5;

    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0 || el.scrollWidth <= el.clientWidth + 1) return;
      // Skip form inputs inside horizontal bar
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      isDown = true;
      didDrag = false;
      startX = e.clientX;
      startScrollLeft = el.scrollLeft;
    };

    const onMouseMove = (e: MouseEvent) => {
      if (!isDown) return;
      const dx = e.clientX - startX;
      if (!didDrag && Math.abs(dx) > DRAG_THRESHOLD) {
        didDrag = true;
        el.style.cursor = 'grabbing';
        el.style.userSelect = 'none';
      }
      if (didDrag) {
        el.scrollLeft = startScrollLeft - dx;
      }
    };

    const stopDrag = () => {
      if (!isDown) return;
      isDown = false;
      el.style.cursor = '';
      el.style.userSelect = '';
    };

    const onClickCapture = (e: MouseEvent) => {
      if (didDrag) {
        didDrag = false;
        e.stopPropagation();
        e.preventDefault();
      }
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', stopDrag);
    el.addEventListener('click', onClickCapture, true);

    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', stopDrag);
      el.removeEventListener('click', onClickCapture, true);
    };
  }, []);

  return ref;
}
