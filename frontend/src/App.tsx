import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { GuestOnly, Loading, StudioLayout } from './components/Layouts';
import { NotFoundPage } from './components/StatusScreens';
import { ScrollToTop } from './components/ScrollToTop';
import { ConfirmProvider } from './components/ConfirmDialog';
import { ForgotPasswordPage, LoginPage, ResetPasswordPage, SignupPage, VerifyEmailPage } from './pages/AuthPages';
import { ClientLoginPage, GalleryPage } from './gallery/GalleryPages';
import { AlbumsPage } from './design/AlbumsPage';
import { MyProductsPage } from './market/MyProductsPage';
import { ProductFormPage } from './market/ProductFormPage';
import { BillingPage } from './pages/BillingPage';
import { EventPage } from './pages/EventPage';
import { EventPhotosPage } from './pages/EventPhotosPage';
import { ProfilePage } from './pages/ProfilePage';
import { StudioHomePage } from './pages/StudioHomePage';
import { RemindersPage } from './pages/RemindersPage';
import { SettingsPage } from './pages/SettingsPage';
import { ThemePage } from './pages/ThemePage';
import { EventsPage, StaffPage } from './pages/StudioPages';

// The Sprint 0 spike page is only bundled into development builds.
const SpikePage = import.meta.env.DEV ? lazy(() => import('./spike/SpikePage')) : null;
// The public pages are only loaded by the visitors who open them.
const HomePage = lazy(() => import('./pages/HomePage'));
const PortalPage = lazy(() => import('./pages/PortalPage'));
const ProductsPage = lazy(() => import('./market/ProductsPage'));
const AlbumDesignPage = lazy(() => import('./design/AlbumDesignPage'));
const AlbumEditorPage = lazy(() => import('./design/AlbumEditorPage'));
const ClientAlbumPage = lazy(() => import('./design/ClientAlbumPage'));
const ProductPage = lazy(() => import('./market/ProductPage'));

export default function App() {
  return (
    <ConfirmProvider>
    <ScrollToTop />
    <Routes>
      <Route path="/" element={<GuestOnly><Suspense fallback={<Loading />}><PortalPage /></Suspense></GuestOnly>} />
      <Route path="/photo-selection" element={<Suspense fallback={<Loading />}><HomePage /></Suspense>} />
      <Route path="/products" element={<Suspense fallback={<Loading />}><ProductsPage /></Suspense>} />
      <Route path="/products/:productId" element={<Suspense fallback={<Loading />}><ProductPage /></Suspense>} />
      <Route path="/album-design" element={<Suspense fallback={<Loading />}><AlbumDesignPage /></Suspense>} />
      <Route path="/album/:token" element={<Suspense fallback={<Loading />}><ClientAlbumPage /></Suspense>} />
      <Route path="/albums/:designId" element={<Suspense fallback={<Loading />}><AlbumEditorPage /></Suspense>} />
      <Route path="/login" element={<GuestOnly><LoginPage /></GuestOnly>} />
      <Route path="/signup" element={<GuestOnly><SignupPage /></GuestOnly>} />
      <Route path="/signup/vendor" element={<GuestOnly><SignupPage vendor /></GuestOnly>} />
      <Route path="/forgot-password" element={<GuestOnly><ForgotPasswordPage /></GuestOnly>} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/verify-email" element={<VerifyEmailPage />} />
      <Route path="/gallery/login" element={<ClientLoginPage />} />
      <Route path="/gallery" element={<GalleryPage />} />
      <Route element={<StudioLayout />}>
        <Route path="/home" element={<StudioHomePage />} />
        <Route path="/events" element={<EventsPage />} />
        <Route path="/events/:eventId" element={<EventPage />} />
        <Route path="/events/:eventId/photos" element={<EventPhotosPage />} />
        <Route path="/albums" element={<AlbumsPage />} />
        <Route path="/my-products" element={<MyProductsPage />} />
        <Route path="/my-products/new" element={<ProductFormPage />} />
        <Route path="/my-products/:productId" element={<ProductFormPage />} />
        <Route path="/staff" element={<StaffPage />} />
        <Route path="/reminders" element={<RemindersPage />} />
        <Route path="/billing" element={<BillingPage />} />
        <Route path="/settings" element={<SettingsPage />}>
          <Route index element={<Navigate to="profile" replace />} />
          <Route path="profile" element={<ProfilePage />} />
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
