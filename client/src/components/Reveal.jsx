import { useEffect, useRef, useState } from 'react';

// One shared observer for every Reveal on the page.
let observer = null;
const callbacks = new WeakMap();
function observe(el, cb) {
  if (typeof IntersectionObserver === 'undefined') { cb(); return () => {}; }
  if (!observer) {
    observer = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) {
          callbacks.get(e.target)?.();
          observer.unobserve(e.target);
          callbacks.delete(e.target);
        }
      }
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
  }
  callbacks.set(el, cb);
  observer.observe(el);
  return () => { observer.unobserve(el); callbacks.delete(el); };
}

/**
 * Slides its content in when it scrolls into view (once).
 * from: 'up' | 'left' | 'right' | 'zoom'; delay in ms for a staggered look.
 */
export default function Reveal({ as: Tag = 'div', from = 'up', delay = 0, className = '', children, ...rest }) {
  const ref = useRef(null);
  const [shown, setShown] = useState(false);
  useEffect(() => (ref.current ? observe(ref.current, () => setShown(true)) : undefined), []);
  const dir = from === 'left' ? 'reveal-left' : from === 'right' ? 'reveal-right' : from === 'zoom' ? 'reveal-zoom' : '';
  return (
    <Tag ref={ref} className={`reveal ${dir} ${shown ? 'is-visible' : ''} ${className}`} style={delay ? { transitionDelay: `${delay}ms` } : undefined} {...rest}>
      {children}
    </Tag>
  );
}
