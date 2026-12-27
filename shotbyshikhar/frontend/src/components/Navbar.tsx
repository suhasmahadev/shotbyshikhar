// Liquid glass navbar — iPhone-style frosted glass
import { useEffect, useRef, useState } from 'react';
import { addTicker, removeTicker } from '../lib/ticker';
import { scrollStore } from '../lib/scrollStore';
import './Navbar.css';

const NAV_LINKS = [
  { label: 'Home', href: '#home' },
  { label: 'Services', href: '#services' },
  { label: 'Gallery', href: '#gallery' },
  { label: 'About', href: '#about' },
  { label: 'Contact', href: '#contact' },
];

export function Navbar() {
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const lastY = useRef(0);
  const [hidden, setHidden] = useState(false);

  const scrolledRef = useRef(false);
  const hiddenRef = useRef(false);

  // Driven by the shared ticker + scrollStore.y (no window.scrollY layout read, setState only on flips)
  useEffect(() => {
    const tick = () => {
      const y = scrollStore.y;
      const nextScrolled = y > 60;
      if (nextScrolled !== scrolledRef.current) {
        scrolledRef.current = nextScrolled;
        setScrolled(nextScrolled);
      }
      let nextHidden = hiddenRef.current;
      if (y > lastY.current + 10 && y > 200) {
        nextHidden = true;
        lastY.current = y;
      } else if (y < lastY.current - 10 || y <= 200) {
        nextHidden = false;
        lastY.current = y;
      } else if (nextHidden && y > lastY.current) {
        lastY.current = y; // track the downward peak so the "scroll up" threshold is measured from it
      }
      if (nextHidden !== hiddenRef.current) {
        hiddenRef.current = nextHidden;
        setHidden(nextHidden);
      }
      return false; // only scrolling changes anything here
    };
    addTicker(tick);
    return () => removeTicker(tick);
  }, []);

  return (
    <nav className={`navbar ${scrolled ? 'scrolled' : ''} ${hidden ? 'hidden' : ''} ${menuOpen ? 'menu-open' : ''}`}>
      <div className="nav-inner">
        {/* Logo */}
        <a href="#home" className="nav-logo" onClick={() => setMenuOpen(false)}>
          <span className="logo-script">Short</span>
          <span className="logo-serif">byShikhar</span>
        </a>

        {/* Desktop links */}
        <ul className="nav-links">
          {NAV_LINKS.map(l => (
            <li key={l.href}>
              <a href={l.href} className="nav-link">{l.label}</a>
            </li>
          ))}
        </ul>

        {/* CTA */}
        <a href="#contact" className="nav-cta">Book Now</a>

        {/* Hamburger */}
        <button
          className={`hamburger ${menuOpen ? 'open' : ''}`}
          aria-label="Toggle menu"
          onClick={() => setMenuOpen(o => !o)}
        >
          <span /><span /><span />
        </button>
      </div>

      {/* Mobile drawer */}
      <div className={`mobile-menu ${menuOpen ? 'open' : ''}`}>
        <ul>
          {NAV_LINKS.map(l => (
            <li key={l.href}>
              <a href={l.href} onClick={() => setMenuOpen(false)}>{l.label}</a>
            </li>
          ))}
          <li>
            <a href="#contact" className="mobile-cta" onClick={() => setMenuOpen(false)}>
              Book a Session
            </a>
          </li>
        </ul>
      </div>
    </nav>
  );
}
