import { useEffect, useState } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import { api, ApiError } from '../lib/api.js';
import { ModelViewer } from '../components/ModelViewer.jsx';
import { AlertCircle, ArrowLeft, Loader2, ShoppingBag } from 'lucide-react';

function getSafeReturnUrl(rawUrl) {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

export function Product3DViewPage() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const safeReturnUrl = getSafeReturnUrl(searchParams.get('returnUrl'));

  const [product, setProduct] = useState(null);
  const [asset, setAsset] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!id) return;

    if (id === 'demo') {
      setProduct({ id: 'demo', name: 'Contemporary Armchair', isDemo: true });
      setAsset({ id: 'demo-asset' });
      setLoading(false);
      return;
    }

    let cancelled = false;
    const loadProduct = async () => {
      try {
        setLoading(true);
        setError(null);
        const data = await api.getProduct(id);
        if (cancelled) return;
        setProduct(data);
        if (data.assets && data.assets.length > 0) {
          setAsset(data.assets[0]);
        } else {
          setError('No 3D model is available for this product yet.');
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : 'Unable to load 3D product view.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadProduct();
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (loading) {
    return (
      <div className="h-[100dvh] w-full flex flex-col items-center justify-center bg-[#F8FAFC] space-y-3">
        <Loader2 className="w-8 h-8 text-forma-accent animate-spin" />
        <p className="text-xs font-medium text-forma-text-secondary">Loading 3D product view…</p>
      </div>
    );
  }

  if (error || !product || !asset) {
    return (
      <div className="h-[100dvh] w-full flex flex-col items-center justify-center p-6 bg-[#F8FAFC] text-center space-y-4">
        <div className="w-12 h-12 rounded-full bg-red-50 text-forma-error flex items-center justify-center">
          <AlertCircle className="w-6 h-6" />
        </div>
        <h1 className="text-base font-bold text-forma-text">3D Model Unavailable</h1>
        <p className="text-xs text-forma-text-secondary max-w-sm">
          {error || 'This 3D model could not be loaded.'}
        </p>
        {safeReturnUrl ? (
          <a
            href={safeReturnUrl}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-forma-accent text-white"
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            <span>Back to Store</span>
          </a>
        ) : (
          <Link
            to="/library"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-forma-accent text-white"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Library</span>
          </Link>
        )}
      </div>
    );
  }

  const modelServeUrl =
    asset.id === 'demo-asset' ? '/models/sample-product.glb' : api.getAssetServeUrl(asset.id);

  return (
    <div className="h-[100dvh] w-full flex flex-col bg-[#F1F5F9]">
      {/* Minimal Customer Top Bar */}
      <header className="flex items-center justify-between gap-3 px-4 py-2.5 bg-white/95 backdrop-blur-md border-b border-forma-border shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          {safeReturnUrl && (
            <a
              href={safeReturnUrl}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-forma-border text-forma-text hover:bg-forma-muted shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Store</span>
            </a>
          )}
          <h1 className="text-sm font-bold text-forma-text truncate">{product.name}</h1>
        </div>
        <span className="text-[11px] font-semibold text-forma-accent bg-forma-accent/10 px-2.5 py-1 rounded-full shrink-0">
          Interactive 3D
        </span>
      </header>

      {/* Dedicated Full-Viewport 3D View */}
      <div className="flex-1 min-h-0 p-2 sm:p-4">
        <ModelViewer
          key={asset.id}
          modelUrl={modelServeUrl}
          productName={product.name}
          enableAR={true}
          className="h-full rounded-2xl"
        />
      </div>
    </div>
  );
}
