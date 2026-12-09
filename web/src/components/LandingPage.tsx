import React, { useEffect } from 'react';
import { ThemeToggle } from './ThemeToggle';
import { MascotArrival } from './MascotArrival';
import { PedalPassLogo } from './PedalPassLogo';
import { DyciLogo } from './DyciLogo';
import './LandingPage.css';

interface LandingPageProps {
  onAdminLogin: () => void;
}

const operations = [
  { title: 'Bicycles and QR codes', text: 'Check which bikes are available and print replacement QR stickers.' },
  { title: 'Rides and repairs', text: 'Review ride activity, track repair reports, and return bikes to service.' },
];

const rideSteps = [
  { icon: 'bluetooth', label: 'Turn on Bluetooth', detail: 'Have Bluetooth on before you tap Unlock.' },
  { icon: 'qr_code_scanner', label: 'Scan the bike', detail: 'Open PedalPass and scan the sticker on the bike.' },
  { icon: 'lock_open', label: 'Unlock and ride', detail: 'Tap Unlock and wait for the smart lock to open.' },
  { icon: 'lock', label: 'Lock and end the ride', detail: 'Fully close the lock and confirm your return in the app.' },
];

export const LandingPage: React.FC<LandingPageProps> = ({ onAdminLogin }) => {
  const [opening, setOpening] = React.useState(() => window.scrollY === 0);

  useEffect(() => {
    if (!opening) return;
    const timer = window.setTimeout(() => setOpening(false), 2500);
    return () => window.clearTimeout(timer);
  }, [opening]);

  return (
    <main className="landing-page">
      <header className="landing-nav">
        <a className="landing-brand" href="#top" aria-label="PedalPass home">
          <span className="landing-brand__logo"><PedalPassLogo size={34} showOuterCard={false} /></span>
          <span><strong>PedalPass</strong><small>Smart Campus Bicycle</small></span>
        </a>
        <nav className="landing-nav__links" aria-label="Main navigation">
          <a href="#how-it-works">How it works</a>
          <a href="#about">Bike station</a>
          <a href="#operations">For staff</a>
        </nav>
        <div className="landing-nav__actions">
          <ThemeToggle />
          <button className="landing-button landing-button--nav" onClick={onAdminLogin} aria-label="Admin login">
            <span className="material-symbols-outlined" aria-hidden="true">admin_panel_settings</span>
            Admin login
          </button>
        </div>
      </header>

      <section id="top" className="landing-hero">
        <div className="landing-hero__copy">
          <h1 className="landing-entrance landing-entrance--two">
            Borrow a bike at DYCI
          </h1>
          <p className="landing-hero__lead landing-entrance landing-entrance--three">
            Pick up and return a campus bicycle at Elida Covered Court. Use the PedalPass app to open the smart lock.
          </p>
          <div className="landing-hero__actions landing-entrance landing-entrance--four">
            <a className="landing-button landing-button--primary" href="#how-it-works">
              <span className="material-symbols-outlined" aria-hidden="true">arrow_downward</span>
              How to borrow a bike
            </a>
          </div>
        </div>

        <div className={opening ? 'landing-hero__visual landing-hero__visual--opening' : 'landing-hero__visual'} aria-label="PedalPass campus rider illustration">
          {opening && <div className="landing-opening" aria-hidden="true" onAnimationEnd={(event) => {
            if (event.target === event.currentTarget) setOpening(false);
          }}>
            <span className="landing-opening__brand">
              {Array.from('PedalPass.', (letter, index) => (
                <span key={index} className="landing-opening__letter" style={{ '--letter-index': index } as React.CSSProperties}>{letter}</span>
              ))}
            </span>
          </div>}
          <div className="landing-mascot-wrap">
            <MascotArrival className="landing-mascot" alt="PedalPass rider cycling on a blue and gold bicycle" />
          </div>
        </div>
      </section>

      <section id="how-it-works" className="landing-section landing-ride" aria-labelledby="ride-heading">
        <h2 id="ride-heading">How to borrow a bike</h2>
        <ol className="landing-ride__track">
          {rideSteps.map((step) => (
            <li className="landing-step" key={step.label}>
              <span className="material-symbols-outlined" aria-hidden="true">{step.icon}</span>
              <div><h3>{step.label}</h3><p>{step.detail}</p></div>
            </li>
          ))}
        </ol>
      </section>

      <section id="about" className="landing-section landing-about" aria-labelledby="about-heading">
        <div className="landing-about__seal"><DyciLogo size={64} /></div>
        <div>
          <h2 id="about-heading">Elida Covered Court</h2>
          <p>PedalPass pickup and return station at Dr. Yanga&apos;s Colleges, Inc. in Bocaue, Bulacan.</p>
        </div>
      </section>

      <section id="operations" className="landing-section landing-operations" aria-labelledby="operations-heading">
        <div>
          <h2 id="operations-heading">For campus staff</h2>
          <button className="landing-button landing-button--secondary" onClick={onAdminLogin}>
            Open admin portal
          </button>
        </div>
        <ul className="landing-operation-list">
          {operations.map((item) => (
            <li key={item.title}>
              <h3>{item.title}</h3><p>{item.text}</p>
            </li>
          ))}
        </ul>
      </section>

      <footer className="landing-footer">
        <div className="landing-brand">
          <span className="landing-brand__logo"><PedalPassLogo size={30} showOuterCard={false} /></span>
          <span><strong>PedalPass</strong><small>Smart Campus Bicycle</small></span>
        </div>
        <p>Dr. Yanga&apos;s Colleges, Inc.</p>
        <button onClick={onAdminLogin}><span className="material-symbols-outlined">login</span>Admin access</button>
      </footer>
    </main>
  );
};
