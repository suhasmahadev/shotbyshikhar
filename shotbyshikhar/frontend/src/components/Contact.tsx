// Contact section
import { useRef, useState } from 'react';
import './Contact.css';

export function Contact() {
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setTimeout(() => {
      setLoading(false);
      setSent(true);
      formRef.current?.reset();
    }, 1200);
  }

  return (
    <section id="contact" className="contact-section">
      <div className="contact-inner">
        <div className="contact-info">
          <p className="eyebrow">Get in Touch</p>
          <h2 className="section-title">Book Your<br /><em>Moment</em></h2>
          <p className="contact-desc">
            Every great story begins with a conversation. Tell us about your event and
            let's create something extraordinary together.
          </p>

          <div className="contact-details">
            <div className="contact-item">
              <span className="ci-icon">📱</span>
              <div>
                <p className="ci-label">Instagram</p>
                <a href="https://instagram.com/shortbyshikhar" target="_blank" rel="noreferrer" className="ci-value">
                  @shortbyshikhar
                </a>
              </div>
            </div>
            <div className="contact-item">
              <span className="ci-icon">📍</span>
              <div>
                <p className="ci-label">Based in</p>
                <p className="ci-value">India — Available Nationwide</p>
              </div>
            </div>
            <div className="contact-item">
              <span className="ci-icon">🕐</span>
              <div>
                <p className="ci-label">Response Time</p>
                <p className="ci-value">Within 24 hours</p>
              </div>
            </div>
          </div>
        </div>

        <div className="contact-form-wrap">
          {sent ? (
            <div className="sent-msg">
              <div className="sent-icon">✓</div>
              <h3>Message Received!</h3>
              <p>We'll be in touch within 24 hours to discuss your vision.</p>
            </div>
          ) : (
            <form ref={formRef} className="contact-form" onSubmit={handleSubmit}>
              <div className="form-row">
                <input name="name" type="text" placeholder="Your Name" required className="form-input" />
                <input name="email" type="email" placeholder="Email Address" required className="form-input" />
              </div>
              <input name="event" type="text" placeholder="Event Type (Wedding, Corporate…)" className="form-input full" />
              <input name="date" type="text" placeholder="Event Date (approximate)" className="form-input full" />
              <textarea name="message" placeholder="Tell us your vision…" rows={4} className="form-input full form-textarea" />
              <button type="submit" className="form-submit" disabled={loading}>
                {loading ? <span className="submit-spinner" /> : 'Send Enquiry'}
              </button>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
