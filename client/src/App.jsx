import { Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import PlaceholderPage from './pages/PlaceholderPage';
import NotFoundPage from './pages/NotFoundPage';

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Navigate to="/board" replace />} />
        <Route
          path="board"
          element={<PlaceholderPage title="Board" milestone={4} description="Kanban board with a column per status." />}
        />
        <Route
          path="applications"
          element={<PlaceholderPage title="Applications" milestone={3} description="Sortable, filterable table of applications." />}
        />
        <Route
          path="dashboard"
          element={<PlaceholderPage title="Dashboard" milestone={6} description="Totals, response rate and weekly charts." />}
        />
        <Route
          path="settings"
          element={<PlaceholderPage title="Settings" milestone={6} description="Gmail connection, sync and account controls." />}
        />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
