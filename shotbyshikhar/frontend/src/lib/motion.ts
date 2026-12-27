export const easeOutExpo = (t: number) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));
export const easeOutQuint = (t: number) => 1 - Math.pow(1 - t, 5);
export const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
export const SCROLL_TO_DURATION = 1.1;
/** Phones and tablets (the main pointer is a finger). They scroll natively, and effects that need a
 *  desktop GPU use a lighter equivalent. The CSS side of the same switch is `@media (pointer: coarse)`. */
export const TOUCH = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
