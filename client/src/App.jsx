import { Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import RequireAuth from './components/RequireAuth';
import LoginPage from './pages/LoginPage';
import SettingsPage from './pages/SettingsPage';
import PlaceholderPage from './pages/PlaceholderPage';
import NotFoundPage from './pages/NotFoundPage';

export default function App() {
  return (
    <Routes>
      <Route path="login" element={<LoginPage />} />
      <Route element={<RequireAuth />}>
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
          <Route path="settings" element={<SettingsPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
  );
}
