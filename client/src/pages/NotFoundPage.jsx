import { Link } from 'react-router-dom';
import { useDocumentTitle } from '../hooks/useDocumentTitle';

export default function NotFoundPage() {
  useDocumentTitle('Page not found');
  return (
    <section className="py-16 text-center">
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <Link to="/board" className="mt-4 inline-block text-indigo-600 dark:text-indigo-400 hover:underline">
        Back to the board
      </Link>
    </section>
  );
}
