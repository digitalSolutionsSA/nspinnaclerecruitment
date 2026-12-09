import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { faqCategories } from './faqData';
import './FAQ.css';

function FAQItem({ q, a, forceOpen }: { q: string; a: string; forceOpen?: boolean }) {
  const [open, setOpen] = useState(false);
  const isOpen = open || !!forceOpen;

  return (
    <div className={`faq-item ${isOpen ? 'open' : ''}`}>
      <button className="faq-question" onClick={() => setOpen(!isOpen)} aria-expanded={isOpen}>
        <span>{q}</span>
        <span className="faq-chevron">{isOpen ? '−' : '+'}</span>
      </button>
      {isOpen && (
        <div className="faq-answer">
          {a.split('\n').map((line, i) => (
            <p key={i} className={line.startsWith('•') || /^\d+\./.test(line) ? 'faq-list-item' : ''}>
              {line || <br />}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

export default function FAQ() {
  const [search, setSearch] = useState('');
  const [activeCat, setActiveCat] = useState<string>('all');

  const query = search.trim().toLowerCase();

  const visible = useMemo(() => {
    return faqCategories
      .filter(cat => activeCat === 'all' || cat.id === activeCat)
      .map(cat => ({
        ...cat,
        items: query
          ? cat.items.filter(i => i.q.toLowerCase().includes(query) || i.a.toLowerCase().includes(query))
          : cat.items,
      }))
      .filter(cat => cat.items.length > 0);
  }, [activeCat, query]);

  return (
    <main className="faq-page">

      {/* Page Hero */}
      <section className="page-hero">
        <div className="page-hero-overlay" />
        <div className="page-hero-content">
          <h1>Frequently Asked Questions</h1>
          <p>Everything you need to know before applying for a farm position in the USA.</p>
        </div>
      </section>

      <section className="faq-section section">
        <div className="container container-narrow">

          <div className="faq-tools">
            <input
              type="search"
              className="faq-search"
              placeholder="Search questions, e.g. visa, costs, documents…"
              value={search}
              onChange={e => setSearch(e.target.value)}
              aria-label="Search frequently asked questions"
            />
            <div className="faq-cats" role="tablist">
              <button
                className={`faq-cat ${activeCat === 'all' ? 'active' : ''}`}
                onClick={() => setActiveCat('all')}
              >
                All
              </button>
              {faqCategories.map(cat => (
                <button
                  key={cat.id}
                  className={`faq-cat ${activeCat === cat.id ? 'active' : ''}`}
                  onClick={() => setActiveCat(cat.id)}
                >
                  {cat.title}
                </button>
              ))}
            </div>
          </div>

          {visible.length === 0 ? (
            <div className="faq-empty">
              No questions match “{search}”. Try another word, or contact us below.
            </div>
          ) : (
            visible.map(cat => (
              <div className="faq-group" key={cat.id}>
                <h2 className="faq-group-title">{cat.title}</h2>
                <div className="faq-list">
                  {cat.items.map(item => (
                    <FAQItem key={item.q} q={item.q} a={item.a} forceOpen={!!query} />
                  ))}
                </div>
              </div>
            ))
          )}

          <div className="faq-cta">
            <h3>Still have questions?</h3>
            <p>
              Get in touch with us at{' '}
              <a href="mailto:gauteng@nspinnaclerecruit.com">gauteng@nspinnaclerecruit.com</a>
              {' '}or on <a href="https://wa.me/27615312915">WhatsApp (061 531 2915)</a>,
              or register as a candidate and your personal agent will assist you.
            </p>
            <Link to="/candidate-registration" className="btn-primary">
              Register as a Candidate
            </Link>
          </div>
        </div>
      </section>

    </main>
  );
}
