import { useEffect, useState } from 'react';
import 'lenis/dist/lenis.css';
import './App.css';
import { initSmoothScroll } from './lib/scrollStore';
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

function App() {
  const [intro, setIntro] = useState(shouldPlayIntro);
  useEffect(() => {
    return initSmoothScroll();
  }, []);

  return (
    <>
      <div className="app" inert={intro}>
        <Navbar />
        <HeroScroll revealed={!intro} />
        <Stats />
        <Services />
        <Albums />
        <About />
        <Contact />
        <Footer />
      </div>
      {intro && <Intro onDone={() => setIntro(false)} />}
    </>
  );
}

export default App;
