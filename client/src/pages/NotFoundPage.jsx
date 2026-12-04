import { Link } from 'react-router-dom';

export default function NotFoundPage() {
  return (
    <section className="py-16 text-center">
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <Link to="/board" className="mt-4 inline-block text-indigo-600 hover:underline">
        Back to the board
      </Link>
    </section>
  );
}
