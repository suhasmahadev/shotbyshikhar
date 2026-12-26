// About / Team section
import './About.css';

export function About() {
  return (
    <section id="about" className="about-section">
      <div className="about-inner">
        <div className="about-text">
          <p className="eyebrow">Our Story</p>
          <h2 className="section-title about-title">More Than<br /><em>a Camera</em></h2>
          <p className="about-para">
            For over <strong>12 years</strong>, Shortbyshikhar has been the trusted eye behind
            India's most celebrated moments. We don't just document events — we tell stories
            with light, motion, and emotion.
          </p>
          <p className="about-para">
            From intimate family milestones to sprawling corporate conferences, from backstage
            at celebrity galas to the quiet tears at a first dance — every frame we craft is
            treated as a <em>unique masterpiece</em>.
          </p>
          <div className="about-philosophy">
            <div className="philosophy-line" />
            <blockquote>
              "We freeze a feeling in time, so you can relive it forever."
            </blockquote>
          </div>
          <a href="#contact" className="btn-primary" style={{ display: 'inline-block', marginTop: '32px' }}>
            Work With Us
          </a>
        </div>

        <div className="about-visual">
          <div className="about-frame">
            <div className="about-frame-inner">
              <div className="about-monogram">SbS</div>
              <div className="about-year-badge">Est. 2012</div>
            </div>
          </div>
          <div className="about-tags">
            <span>Wedding</span>
            <span>Corporate</span>
            <span>Celebrity</span>
            <span>Drone</span>
            <span>Cinematic</span>
          </div>
        </div>
      </div>
    </section>
  );
}
