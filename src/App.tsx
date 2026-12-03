import { ErrorBoundary } from './components/ErrorBoundary';
import { Footer } from './components/Footer';
import { Navbar } from './components/Navbar';
import { SecretAdminModal } from './components/SecretAdminModal';
import { AppProvider, useApp } from './context/AppContext';
import { AdminPortalPage } from './pages/AdminPortalPage';
import { AuthPage } from './pages/AuthPage';
import { CommunityPage } from './pages/CommunityPage';
import { HomePage } from './pages/HomePage';
import { JoinAdminPage } from './pages/JoinAdminPage';
import { NewsPage } from './pages/NewsPage';
import { ProfilePage } from './pages/ProfilePage';

function PageRouter() {
  const { page } = useApp();

  switch (page) {
    case 'home':
      return <HomePage />;
    case 'news':
      return <NewsPage />;
    case 'community':
      return <CommunityPage />;
    case 'auth':
      return <AuthPage />;
    case 'profile':
      return <ProfilePage />;
    case 'join-admin':
      return <JoinAdminPage />;
    case 'admin-portal':
      return <AdminPortalPage />;
    default:
      return <HomePage />;
  }
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <div className="min-h-screen flex flex-col bg-[#121212] text-[#ECEFF1]">
          <Navbar />
          <main className="flex-1">
            <PageRouter />
          </main>
          <Footer />
          <SecretAdminModal />
        </div>
      </AppProvider>
    </ErrorBoundary>
  );
}
