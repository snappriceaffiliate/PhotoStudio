import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { GuestOnly, Loading, StudioLayout } from './components/Layouts';
import { NotFoundPage } from './components/StatusScreens';
import { ConfirmProvider } from './components/ConfirmDialog';
import { ForgotPasswordPage, LoginPage, ResetPasswordPage, SignupPage, VerifyEmailPage } from './pages/AuthPages';
import { ClientLoginPage, GalleryPage } from './gallery/GalleryPages';
import { BillingPage } from './pages/BillingPage';
import { EventPage } from './pages/EventPage';
import { EventPhotosPage } from './pages/EventPhotosPage';
import { ProfilePage } from './pages/ProfilePage';
import { RemindersPage } from './pages/RemindersPage';
import { SettingsPage } from './pages/SettingsPage';
import { ThemePage } from './pages/ThemePage';
import { ClientPage } from './clients/ClientPage';
import { ClientsPage } from './clients/ClientsPage';
import { PaymentSettingsPage } from './clients/PaymentSettingsPage';
import { ReceiptPage } from './clients/ReceiptPage';
import { PageEditor } from './studio-page/PageEditor';
import { EventsPage, StaffPage } from './pages/StudioPages';

// The Sprint 0 spike page is only bundled into development builds.
const SpikePage = import.meta.env.DEV ? lazy(() => import('./spike/SpikePage')) : null;
// The public home page is only loaded by visitors who are not logged in.
const HomePage = lazy(() => import('./pages/HomePage'));
// A studio's public page, for couples.
const PublicStudioPage = lazy(() => import('./studio-page/PublicStudioPage'));
// Open to everyone: posts by studios and visitors, and the list of studios.
const CommunityPage = lazy(() => import('./community/CommunityPage'));
const StudiosPage = lazy(() => import('./community/StudiosPage'));

export default function App() {
  return (
    <ConfirmProvider>
    <Routes>
      <Route path="/" element={<GuestOnly><Suspense fallback={<Loading />}><HomePage /></Suspense></GuestOnly>} />
      <Route path="/login" element={<GuestOnly><LoginPage /></GuestOnly>} />
      <Route path="/signup" element={<GuestOnly><SignupPage /></GuestOnly>} />
      <Route path="/forgot-password" element={<GuestOnly><ForgotPasswordPage /></GuestOnly>} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/verify-email" element={<VerifyEmailPage />} />
      <Route path="/s/:slug" element={<Suspense fallback={<Loading />}><PublicStudioPage /></Suspense>} />
      <Route path="/community" element={<Suspense fallback={<Loading />}><CommunityPage /></Suspense>} />
      <Route path="/community/:postId" element={<Suspense fallback={<Loading />}><CommunityPage /></Suspense>} />
      <Route path="/studios" element={<Suspense fallback={<Loading />}><StudiosPage /></Suspense>} />
      <Route path="/gallery/login" element={<ClientLoginPage />} />
      <Route path="/gallery" element={<GalleryPage />} />
      <Route element={<StudioLayout />}>
        <Route path="/events" element={<EventsPage />} />
        <Route path="/events/:eventId" element={<EventPage />} />
        <Route path="/events/:eventId/photos" element={<EventPhotosPage />} />
        <Route path="/clients" element={<ClientsPage />} />
        <Route path="/clients/:clientId" element={<ClientPage />} />
        <Route path="/clients/:clientId/receipts/:paymentId" element={<ReceiptPage />} />
        <Route path="/staff" element={<StaffPage />} />
        <Route path="/reminders" element={<RemindersPage />} />
        <Route path="/billing" element={<BillingPage />} />
        <Route path="/settings" element={<SettingsPage />}>
          <Route index element={<Navigate to="profile" replace />} />
          <Route path="profile" element={<ProfilePage />} />
          <Route path="page" element={<PageEditor />} />
          <Route path="payments" element={<PaymentSettingsPage />} />
          <Route path="theme" element={<ThemePage />} />
        </Route>
        {/* Older addresses */}
        <Route path="/profile" element={<Navigate to="/settings/profile" replace />} />
        <Route path="/branding" element={<Navigate to="/settings/theme" replace />} />
      </Route>
      {SpikePage && (
        <Route path="/dev/spikes" element={<Suspense fallback={<Loading />}><SpikePage /></Suspense>} />
      )}
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
    </ConfirmProvider>
  );
}
