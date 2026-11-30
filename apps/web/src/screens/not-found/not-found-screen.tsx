import { Link } from '@tanstack/react-router';
import { notFoundTexts } from './texts';

// An address after login that has no screen yet (for example a company address before INV-82).
export function NotFoundScreen() {
  return (
    <section className="not-found">
      <h1>{notFoundTexts.title}</h1>
      <Link to="/">{notFoundTexts.toCompanies}</Link>
    </section>
  );
}
