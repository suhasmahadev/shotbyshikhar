import { useEffect } from 'react';
import 'lenis/dist/lenis.css';
import './App.css';
import { initSmoothScroll } from './lib/scrollStore';
import { Navbar } from './components/Navbar';
import { HeroScroll } from './components/HeroScroll';
import { Stats } from './components/Stats';
import { Services } from './components/Services';
import { Albums } from './components/albums/Albums';
import { About } from './components/About';
import { Contact } from './components/Contact';
import { Footer } from './components/Footer';

function App() {
  useEffect(() => {
    return initSmoothScroll();
  }, []);

  return (
    <div className="app">
      <Navbar />
      <HeroScroll />
      <Stats />
      <Services />
      <Albums />
      <About />
      <Contact />
      <Footer />
    </div>
  );
}

export default App;
