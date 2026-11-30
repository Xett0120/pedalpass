import React from 'react';
import { PedalPassLogo } from './PedalPassLogo';
import { DyciLogo } from './DyciLogo';
import './LandingPage.css';

interface LandingPageProps {
  onAdminLogin: () => void;
}

const riderSteps = [
  ['Scan the bicycle QR', 'Open PedalPass and scan the label attached to an available bicycle.'],
  ['Unlock and begin', 'The app verifies the rider and sends a one-time command to the smart lock.'],
  ['Watch the ride time', 'Ride reminders appear before the campus time limit is reached.'],
  ['Return to Elida Covered Court', 'Close the ring lock fully, then answer the short ride-experience question.'],
];

const adminTasks = [
  ['Fleet', 'See which bicycles are available, in use, under inspection, or under maintenance.'],
  ['Reports', 'Review problems submitted by riders and follow each maintenance report to completion.'],
  ['Riders', 'Approve student and faculty accounts after identity documents are reviewed.'],
  ['Activity', 'Review completed rides, usage periods, and bicycle history.'],
];

export const LandingPage: React.FC<LandingPageProps> = ({ onAdminLogin }) => (
  <main className="landing-page">
    <header className="landing-header">
      <a className="landing-identity" href="#top" aria-label="PedalPass home">
        <PedalPassLogo size={38} showOuterCard={false} />
        <span><strong>PedalPass</strong><small>DYCI campus bicycle service</small></span>
      </a>
      <nav aria-label="Page sections">
        <a href="#riders">For riders</a>
        <a href="#operations">For administrators</a>
        <a href="#campus">Campus information</a>
      </nav>
      <button className="landing-admin-link" onClick={onAdminLogin}>Administrator sign in</button>
    </header>

    <section id="top" className="landing-hero">
      <div className="landing-hero__copy">
        <p className="landing-overline">DR. YANGA&apos;S COLLEGES, INC.</p>
        <h1>Borrow a campus bicycle from Elida Covered Court.</h1>
        <p className="landing-intro">
          PedalPass gives approved DYCI students and faculty a direct way to scan, unlock, use, and return a campus bicycle.
        </p>
        <div className="landing-hero__actions">
          <a href="#riders">Read the rider instructions</a>
          <button onClick={onAdminLogin}>Open the admin portal</button>
        </div>
        <dl className="landing-facts">
          <div><dt>Station</dt><dd>Elida Covered Court</dd></div>
          <div><dt>Eligible riders</dt><dd>Approved students and faculty</dd></div>
          <div><dt>Campus fare</dt><dd>No charge</dd></div>
        </dl>
      </div>

      <figure className="landing-hero__figure">
        <div className="landing-hero__image">
          <img src="/images/pedalpass-app-mascot.png" alt="PedalPass campus bicycle rider" />
        </div>
        <figcaption>
          <strong>One station, one clear return point.</strong>
          Every PedalPass bicycle is collected from and returned to Elida Covered Court.
        </figcaption>
      </figure>
    </section>

    <section id="riders" className="landing-section landing-riders">
      <header className="landing-section__header">
        <p className="landing-overline">RIDER INSTRUCTIONS</p>
        <h2>Four steps from scan to return</h2>
        <p>The mobile app keeps the process short and shows the current bicycle whenever a ride is active.</p>
      </header>
      <ol className="landing-instructions">
        {riderSteps.map(([title, detail], index) => (
          <li key={title}>
            <span aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
            <div><h3>{title}</h3><p>{detail}</p></div>
          </li>
        ))}
      </ol>
    </section>

    <section id="operations" className="landing-section landing-operations">
      <div className="landing-operations__heading">
        <p className="landing-overline">CAMPUS OPERATIONS</p>
        <h2>Records for the people responsible for the bicycle service</h2>
        <p>The web portal is an administrative workspace for DYCI staff. It is not a public rider account page.</p>
        <button onClick={onAdminLogin}>Administrator sign in</button>
      </div>
      <div className="landing-task-list">
        {adminTasks.map(([title, detail]) => (
          <article key={title}>
            <h3>{title}</h3>
            <p>{detail}</p>
          </article>
        ))}
      </div>
    </section>

    <section id="campus" className="landing-section landing-campus">
      <div className="landing-campus__seal"><DyciLogo size={88} /></div>
      <div>
        <p className="landing-overline">DYCI CAMPUS SERVICE</p>
        <h2>Built around a real station and a defined campus workflow</h2>
        <p>
          PedalPass supports bicycle access at Dr. Yanga&apos;s Colleges, Inc. in Bocaue, Bulacan. Accounts require approval,
          rides have a configurable time limit, and rider feedback is retained with ride history.
        </p>
      </div>
    </section>

    <footer className="landing-footer">
      <div className="landing-identity">
        <PedalPassLogo size={32} showOuterCard={false} />
        <span><strong>PedalPass</strong><small>DYCI campus bicycle service</small></span>
      </div>
      <p>Elida Covered Court · Bocaue, Bulacan</p>
      <button onClick={onAdminLogin}>Admin access</button>
    </footer>
  </main>
);
