import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Navbar } from './components/Navbar.jsx';
import { Footer } from './components/Footer.jsx';
import { LandingPage } from './pages/LandingPage.jsx';
import { UploadPage } from './pages/UploadPage.jsx';
import { GenerationPage } from './pages/GenerationPage.jsx';
import { ViewerPage } from './pages/ViewerPage.jsx';
import { Product3DViewPage } from './pages/Product3DViewPage.jsx';
import { LibraryPage } from './pages/LibraryPage.jsx';
import { ShopifyPreviewPage } from './pages/ShopifyPreviewPage.jsx';

function AppShell({ children }) {
  return (
    <div className="min-h-screen flex flex-col bg-forma-bg text-forma-text">
      <Navbar />
      <main className="flex-1">{children}</main>
      <Footer />
    </div>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* Dedicated clutter-free 3D product view for qibo.in & embeds */}
        <Route path="/view/:id" element={<Product3DViewPage />} />
        <Route path="/embed/:id" element={<Product3DViewPage />} />

        <Route path="/" element={<AppShell><LandingPage /></AppShell>} />
        <Route path="/upload" element={<AppShell><UploadPage /></AppShell>} />
        <Route path="/shopify/preview" element={<AppShell><ShopifyPreviewPage /></AppShell>} />
        <Route path="/generations/:id" element={<AppShell><GenerationPage /></AppShell>} />
        <Route path="/viewer/:id" element={<AppShell><ViewerPage /></AppShell>} />
        <Route path="/library" element={<AppShell><LibraryPage /></AppShell>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
