import { Helmet } from "react-helmet-async";
import { Link } from "react-router-dom";
import "../styles/contact.css";
import "../styles/delete-account.css";

// Shared layout for the Privacy Policy and Terms pages.
export default function LegalPage({ title, intro, sections, embedded = false }) {
  // Inside the member dashboard: no website hero, same cards as the rest of the dashboard.
  if (embedded) {
    const slug = (i) => `legal-section-${i}`;
    return (
      <div className="member-info-page">
        <Link to="/settings#help" className="member-back">
          ‹ Back to Settings
        </Link>
        <div className="info-split">
          <aside className="info-hero">
            <p className="member-eyebrow light">Legal</p>
            <h2>{title}</h2>
            <p className="info-hero-text">{intro}</p>
            <nav className="hero-toc" aria-label="Sections">
              {sections.map((s, i) => (
                <a
                  key={s.h}
                  href={`#${slug(i)}`}
                  onClick={(e) => {
                    e.preventDefault();
                    document.getElementById(slug(i))?.scrollIntoView({ behavior: "smooth", block: "start" });
                  }}
                >
                  {s.h}
                </a>
              ))}
            </nav>
            <div className="hero-links">
              <Link to="/help">Help &amp; support</Link>
            </div>
          </aside>

          <article className="member-info-card info-main">
            {sections.map((s, i) => (
              <section className="member-info-section" id={slug(i)} key={s.h}>
                <h3>{s.h}</h3>
                {s.p.map((t, j) => (
                  <p key={j}>{t}</p>
                ))}
                {s.ul && (
                  <ul>
                    {s.ul.map((t) => (
                      <li key={t}>{t}</li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </article>
        </div>
      </div>
    );
  }

  return (
    <div className="contact-page delete-account-page">
      <Helmet>
        <title>{title} | Exclusive Cooperative</title>
      </Helmet>
      <section className="page-hero">
        <p className="eyebrow">Legal</p>
        <h1>{title}</h1>
        <p className="page-hero-sub">{intro}</p>
      </section>
      <div className="delete-account-body">
        {sections.map((s) => (
          <section className="delete-account-card" key={s.h}>
            <h2>{s.h}</h2>
            {s.p.map((t, i) => (
              <p key={i}>{t}</p>
            ))}
            {s.ul && (
              <ul>
                {s.ul.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
