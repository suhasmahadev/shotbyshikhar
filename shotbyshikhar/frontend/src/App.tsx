import { startTransition, useEffect, useState } from 'react';
import 'lenis/dist/lenis.css';
import './App.css';
import { initSmoothScroll } from './lib/scrollStore';
import { markFirstScreenPainted, onFirstScreenPainted } from './lib/firstScreen';
import { Navbar } from './components/Navbar';
import { HeroScroll } from './components/HeroScroll';
import { Intro } from './components/intro/Intro';
import { shouldPlayIntro } from './components/intro/introGate';
import { Stats } from './components/Stats';
import { Services } from './components/Services';
import { Albums } from './components/albums/Albums';
import { About } from './components/About';
import { Contact } from './components/Contact';
import { Footer } from './components/Footer';

/** Everything after the hero, in page order. */
const REST = [Stats, Services, Albums, About, Contact, Footer];

function App() {
  const [intro, setIntro] = useState(shouldPlayIntro);
  // While the intro covers the page, the sections below the hero mount after the first paint, one at a time,
  // so the intro never drops frames for them. Without the intro (deep links, reloads) they all mount at once,
  // so hash targets and scroll restoration keep working.
  const [mounted, setMounted] = useState(intro ? 0 : REST.length);
  useEffect(() => {
    if (mounted >= REST.length) {
      markFirstScreenPainted();
      return;
    }
    const mountNext = () => startTransition(() => setMounted(mounted + 1));
    if (mounted > 0) {
      const t = setTimeout(mountNext, 60);
      return () => clearTimeout(t);
    }
    const off = onFirstScreenPainted(mountNext);
    const fallback = setTimeout(markFirstScreenPainted, 2500); // e.g. opened in a background tab, where rAF is paused
    return () => {
      off();
      clearTimeout(fallback);
    };
  }, [mounted]);
  useEffect(() => {
    return initSmoothScroll();
  }, []);

  return (
    <>
      <div className="app" inert={intro}>
        <Navbar />
        <HeroScroll revealed={!intro} />
        {REST.slice(0, mounted).map((Section, i) => <Section key={i} />)}
      </div>
      {intro && <Intro onDone={() => setIntro(false)} />}
    </>
  );
}

export default App;
