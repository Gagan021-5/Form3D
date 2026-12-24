import { useEffect, useRef, useState } from 'react';
import { useParams, useNavigate, useSearchParams, Link } from 'react-router-dom';
import { api, ApiError } from '../lib/api.js';
import { ModelViewer } from '../components/ModelViewer.jsx';
import { WallARModal } from '../components/WallARModal.jsx';
import { PRODUCT_CATEGORIES } from '@forma3d/shared';
import {
  ArrowLeft,
  Download,
  Layers,
  Calendar,
  HardDrive,
  AlertCircle,
  Loader2,
  FileBox,
  Tag,
  ExternalLink,
  Copy,
  Check,
  Code2,
  Camera,
  Ruler,
  Smartphone,
} from 'lucide-react';

export function ViewerPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [product, setProduct] = useState(() =>
    id === 'demo'
      ? {
          id: 'demo',
          name: 'Contemporary Armchair',
          category: 'furniture',
          createdAt: new Date().toISOString(),
          isDemo: true,
        }
      : null
  );
  const [asset, setAsset] = useState(() =>
    id === 'demo'
      ? {
          id: 'demo-asset',
          format: 'glb',
          fileSize: 6256,
        }
      : null
  );
  const [category, setCategory] = useState(() => (id === 'demo' ? 'furniture' : ''));
  const [isUpdatingCategory, setIsUpdatingCategory] = useState(false);
  const [loading, setLoading] = useState(() => id !== 'demo');
  const [isRestoringModel, setIsRestoringModel] = useState(false);
  const [isUploadingUsdz, setIsUploadingUsdz] = useState(false);
  const [restoreError, setRestoreError] = useState(null);
  const [copiedType, setCopiedType] = useState(null);
  const [error, setError] = useState(null);

  // Dimensions & Variant Editing
  const [widthCm, setWidthCm] = useState('');
  const [heightCm, setHeightCm] = useState('');
  const [depthCm, setDepthCm] = useState('');
  const [savingDims, setSavingDims] = useState(false);
  const [dimsSavedMsg, setDimsSavedMsg] = useState(null);

  // Variant selection & separate Wall AR modal
  const [selectedFinish, setSelectedFinish] = useState(null);
  const [selectedSize, setSelectedSize] = useState(null);
  const [showWallAR, setShowWallAR] = useState(
    () => searchParams.get('mode') === 'ar' || searchParams.get('ar') === 'true'
  );

  const modelFileInputRef = useRef(null);
  const usdzFileInputRef = useRef(null);

  useEffect(() => {
    if (!id || id === 'demo') return;

    const fetchProduct = async () => {
      try {
        const data = await api.getProduct(id);
        setProduct(data);
        setCategory(data.category || '');
        setWidthCm(data.widthCm ? String(data.widthCm) : '');
        setHeightCm(data.heightCm ? String(data.heightCm) : '');
        setDepthCm(data.depthCm ? String(data.depthCm) : '');
        setSelectedFinish(data.frameFinishes?.[0] || null);
        setSelectedSize(data.sizeVariants?.[0] || null);

        if (data.assets && data.assets.length > 0) {
          setAsset(data.assets[0]);
        } else if (
          data.latestJob &&
          ['QUEUED', 'PROCESSING', 'DOWNLOADING'].includes(data.latestJob.status)
        ) {
          navigate(`/generations/${data.latestJob.id}`, { replace: true });
          return;
        } else {
          setError('No generated 3D model found for this product.');
        }
      } catch (err) {
        console.error('Failed to load product for viewer:', err);
        if (err instanceof ApiError) {
          setError(err.message);
        } else {
          setError('Failed to load 3D model. Please verify product ID.');
        }
      } finally {
        setLoading(false);
      }
    };

    fetchProduct();
  }, [id, navigate]);

  const handleCategoryChange = async (newCategory) => {
    if (product?.isDemo) {
      setCategory(newCategory || '');
      return;
    }
    try {
      setIsUpdatingCategory(true);
      const updated = await api.updateProduct(product.id, {
        category: newCategory || null,
      });
      setProduct((prev) => ({ ...prev, category: updated.category }));
      setCategory(updated.category || '');
    } catch (err) {
      console.error('Failed to update category:', err);
    } finally {
      setIsUpdatingCategory(false);
    }
  };

  const handleSaveDimensions = async (e) => {
    e.preventDefault();
    if (!product || product.isDemo) return;
    setRestoreError(null);
    setDimsSavedMsg(null);
    try {
      setSavingDims(true);
      const updated = await api.updateProduct(product.id, {
        widthCm: widthCm ? parseFloat(widthCm) : null,
        heightCm: heightCm ? parseFloat(heightCm) : null,
        depthCm: depthCm ? parseFloat(depthCm) : null,
      });
      setProduct((prev) => ({
        ...prev,
        widthCm: updated.widthCm,
        heightCm: updated.heightCm,
        depthCm: updated.depthCm,
      }));
      setDimsSavedMsg('Saved physical dimensions');
      setTimeout(() => setDimsSavedMsg(null), 2500);
    } catch (err) {
      setRestoreError(err.message || 'Could not save dimensions.');
    } finally {
      setSavingDims(false);
    }
  };

  const handleDownload = () => {
    if (!asset) return;
    const downloadUrl =
      asset.id === 'demo-asset'
        ? '/models/sample-product.glb'
        : api.getAssetDownloadUrl(asset.id);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = `${product?.name || 'model'}.glb`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleRestoreModel = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !product || product.isDemo) return;

    setRestoreError(null);
    setIsRestoringModel(true);
    try {
      const updated = await api.uploadProductModel(product.id, file);
      const restoredAsset = updated.assets?.[0];
      if (!restoredAsset) throw new Error('The upload completed without returning a model asset.');

      setProduct((prev) => ({ ...prev, assets: updated.assets }));
      setAsset(restoredAsset);
    } catch (err) {
      setRestoreError(err.message || 'Could not restore this model. Please try again.');
    } finally {
      setIsRestoringModel(false);
    }
  };

  const handleUploadUsdz = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !asset || product?.isDemo) return;

    setRestoreError(null);
    setIsUploadingUsdz(true);
    try {
      const updatedAsset = await api.uploadAssetUsdz(asset.id, file);
      setAsset((prev) => ({ ...prev, ...updatedAsset }));
    } catch (err) {
      setRestoreError(err.message || 'Failed to upload .usdz file.');
    } finally {
      setIsUploadingUsdz(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-24 text-center space-y-3">
        <Loader2 className="w-8 h-8 text-forma-accent animate-spin mx-auto" />
        <p className="text-sm font-medium text-forma-text">Loading 3D asset and metadata...</p>
      </div>
    );
  }

  if (error || !product || !asset) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16 text-center space-y-4">
        <div className="w-12 h-12 rounded-full bg-red-50 flex items-center justify-center text-forma-error mx-auto">
          <AlertCircle className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-bold text-forma-text">Model Not Available</h2>
        <p className="text-xs text-forma-text-secondary max-w-sm mx-auto">
          {error || 'The requested 3D model could not be located on disk.'}
        </p>
        <div className="flex items-center justify-center gap-3 pt-2">
          <Link
            to="/library"
            className="px-4 py-2 rounded-lg text-xs font-semibold bg-forma-accent text-white hover:bg-forma-accent-hover transition-colors flex items-center gap-1.5"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Back to Library</span>
          </Link>
          <Link
            to="/upload"
            className="px-4 py-2 rounded-lg text-xs font-medium border border-forma-border bg-white text-forma-text hover:bg-forma-muted transition-colors"
          >
            Create New Model
          </Link>
        </div>
      </div>
    );
  }

  const modelServeUrl =
    asset.id === 'demo-asset' ? '/models/sample-product.glb' : api.getAssetServeUrl(asset);
  const usdzUrl = asset.id === 'demo-asset' ? null : api.getAssetUsdzUrl(asset);
  const posterUrl = product.sourceImagePath ? api.getProductImageUrl(product.id) : asset.posterUrl || null;

  const baseDimensions =
    product.widthCm && product.heightCm
      ? { widthCm: product.widthCm, heightCm: product.heightCm, depthCm: product.depthCm ?? null }
      : null;

  const activeDimensions =
    selectedSize?.widthCm && selectedSize?.heightCm
      ? {
          widthCm: selectedSize.widthCm,
          heightCm: selectedSize.heightCm,
          depthCm: selectedSize.depthCm ?? baseDimensions?.depthCm ?? null,
        }
      : baseDimensions;

  return (
    <div className="max-w-6xl mx-auto px-4 py-8 space-y-6">
      {/* Top Bar Navigation & Info */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-forma-border">
        <div className="flex items-center gap-3">
          <Link
            to="/library"
            className="p-2 rounded-lg border border-forma-border text-forma-text hover:bg-forma-muted transition-colors"
            title="Back to Model Library"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl font-bold text-forma-text tracking-tight">
                {product.name}
              </h1>
              {product.isDemo ? (
                <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-forma-accent uppercase tracking-wider">
                  Demo Showcase
                </span>
              ) : (
                product.category && (
                  <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-forma-muted border border-forma-border text-forma-text-secondary capitalize">
                    {product.category}
                  </span>
                )
              )}
              {asset.isOptimized && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700">
                  Optimized ({asset.compressionCodec || 'Draco'})
                </span>
              )}
            </div>
            <div className="flex items-center gap-3 text-xs text-forma-text-secondary mt-0.5 flex-wrap">
              <span className="flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5" />
                <span>{new Date(product.createdAt).toLocaleDateString()}</span>
              </span>
              <span>&bull;</span>
              <span className="flex items-center gap-1">
                <HardDrive className="w-3.5 h-3.5" />
                <span>
                  {(asset.fileSize / (1024 * 1024)).toFixed(2)} MB
                  {asset.originalFileSize && asset.originalFileSize > asset.fileSize
                    ? ` (down from ${(asset.originalFileSize / (1024 * 1024)).toFixed(2)} MB)`
                    : ''}
                </span>
              </span>
              {activeDimensions && (
                <>
                  <span>&bull;</span>
                  <span className="flex items-center gap-1 font-mono">
                    <Ruler className="w-3.5 h-3.5" />
                    <span>
                      {activeDimensions.widthCm} × {activeDimensions.heightCm}
                      {activeDimensions.depthCm ? ` × ${activeDimensions.depthCm}` : ''} cm
                    </span>
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Separate Actions: Re-upload, View on Your Wall, 3D View, Download */}
        <div className="flex items-center gap-2 flex-wrap">
          {!product.isDemo && (
            <>
              <input
                ref={modelFileInputRef}
                type="file"
                accept=".glb,model/gltf-binary"
                className="hidden"
                onChange={handleRestoreModel}
              />
              <button
                onClick={() => modelFileInputRef.current?.click()}
                disabled={isRestoringModel}
                className="px-3 py-2 text-xs font-medium border border-forma-border text-forma-text hover:bg-forma-muted disabled:opacity-60 rounded-lg flex items-center gap-1.5 transition-colors"
                title="Upload and optimize a new GLB"
              >
                {isRestoringModel ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileBox className="w-3.5 h-3.5" />}
                <span>{isRestoringModel ? 'Optimizing…' : 'Replace GLB'}</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setShowWallAR(true)}
            className="px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 active:scale-95 rounded-lg shadow-md flex items-center gap-2 transition-all"
          >
            <Camera className="w-4 h-4" />
            <span>View on Your Wall</span>
          </button>

          <Link
            to={`/view/${product.id}`}
            className="px-3.5 py-2 text-xs font-semibold text-white bg-forma-accent hover:bg-forma-accent-hover rounded-lg shadow-sm flex items-center gap-1.5 transition-all"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>3D View</span>
          </Link>

          <button
            onClick={handleDownload}
            className="px-3 py-2 text-xs font-medium border border-forma-border text-forma-text hover:bg-forma-muted rounded-lg flex items-center gap-1.5 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Download</span>
          </button>
        </div>
      </div>

      {/* Main 3D Studio & Sidebar Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        {/* Left: Interactive 3D Viewer */}
        <div className="lg:col-span-3 bg-forma-surface rounded-2xl border border-forma-border p-4 card-shadow">
          <div className="h-[420px] sm:h-[540px] w-full">
            {restoreError && (
              <p role="alert" className="mb-2 text-xs text-forma-error">{restoreError}</p>
            )}
            <ModelViewer
              key={asset.id}
              modelUrl={modelServeUrl}
              posterUrl={posterUrl}
              productName={product.name}
              onDownload={handleDownload}
              lazyLoad={false}
              baseDimensions={baseDimensions}
              frameFinishes={product.frameFinishes || null}
              sizeVariants={product.sizeVariants || null}
              selectedFinish={selectedFinish}
              selectedSize={selectedSize}
              onSelectFinish={setSelectedFinish}
              onSelectSize={setSelectedSize}
              className="h-full"
            />
          </div>
        </div>

        {/* Right: Metadata, Dimensions, iOS USDZ & Shopify Embed */}
        <div className="space-y-5">
          {/* Card: Qibo.in Dedicated 3D & Wall Links */}
          <div className="bg-forma-surface rounded-xl border border-forma-border p-5 card-shadow space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-forma-text flex items-center gap-1.5">
                <Code2 className="w-3.5 h-3.5 text-forma-accent" />
                <span>Qibo.in Integration</span>
              </h3>
              <span className="text-[10px] font-bold text-forma-accent bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-full">
                Ready
              </span>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  const url = `${window.location.origin}/view/${product.id}`;
                  navigator.clipboard?.writeText(url);
                  setCopiedType('link');
                  setTimeout(() => setCopiedType(null), 2000);
                }}
                className="w-full py-2 px-3 rounded-lg text-xs font-semibold bg-forma-accent text-white hover:bg-forma-accent-hover transition-colors flex items-center justify-center gap-1.5"
              >
                {copiedType === 'link' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedType === 'link' ? 'Copied 3D Link!' : 'Copy Explore in 3D Link'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const url = `${window.location.origin}/view/${product.id}?mode=ar`;
                  navigator.clipboard?.writeText(url);
                  setCopiedType('ar');
                  setTimeout(() => setCopiedType(null), 2000);
                }}
                className="w-full py-2 px-3 rounded-lg text-xs font-semibold border border-forma-border hover:bg-forma-muted text-forma-text transition-colors flex items-center justify-center gap-1.5"
              >
                {copiedType === 'ar' ? <Check className="w-3.5 h-3.5 text-forma-success" /> : <Camera className="w-3.5 h-3.5" />}
                <span>{copiedType === 'ar' ? 'Copied Wall AR Link!' : 'Copy View on Wall Link'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const iframeCode = `<iframe src="${window.location.origin}/embed/${product.id}?autoload=0" width="100%" height="520" style="border:0;border-radius:16px;" allowfullscreen loading="lazy"></iframe>`;
                  navigator.clipboard?.writeText(iframeCode);
                  setCopiedType('embed');
                  setTimeout(() => setCopiedType(null), 2000);
                }}
                className="w-full py-2 px-3 rounded-lg text-xs font-semibold border border-forma-border hover:bg-forma-muted text-forma-text transition-colors flex items-center justify-center gap-1.5"
              >
                {copiedType === 'embed' ? <Check className="w-3.5 h-3.5 text-forma-success" /> : <Code2 className="w-3.5 h-3.5" />}
                <span>{copiedType === 'embed' ? 'Copied Embed!' : 'Copy Lazy Iframe Embed'}</span>
              </button>
            </div>
          </div>

          {/* Card: Physical Dimensions (Width x Height x Depth) */}
          {!product.isDemo && (
            <form
              onSubmit={handleSaveDimensions}
              className="bg-forma-surface rounded-xl border border-forma-border p-5 card-shadow space-y-3 text-xs"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-bold uppercase tracking-wider text-forma-text-secondary flex items-center gap-1.5">
                  <Ruler className="w-3.5 h-3.5 text-forma-accent" />
                  <span>Artwork Dimensions (cm)</span>
                </h3>
                {dimsSavedMsg && <span className="text-[11px] text-forma-success font-semibold">Saved</span>}
              </div>

              <div className="grid grid-cols-3 gap-2">
                <label className="space-y-1">
                  <span className="text-[10px] text-forma-text-secondary block">Width</span>
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    value={widthCm}
                    onChange={(e) => setWidthCm(e.target.value)}
                    placeholder="e.g. 60"
                    className="w-full px-2 py-1.5 rounded-lg border border-forma-border font-mono text-xs"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] text-forma-text-secondary block">Height</span>
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    value={heightCm}
                    onChange={(e) => setHeightCm(e.target.value)}
                    placeholder="e.g. 90"
                    className="w-full px-2 py-1.5 rounded-lg border border-forma-border font-mono text-xs"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] text-forma-text-secondary block">Depth</span>
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    value={depthCm}
                    onChange={(e) => setDepthCm(e.target.value)}
                    placeholder="e.g. 4.5"
                    className="w-full px-2 py-1.5 rounded-lg border border-forma-border font-mono text-xs"
                  />
                </label>
              </div>

              <button
                type="submit"
                disabled={savingDims}
                className="w-full py-1.5 rounded-lg border border-forma-border hover:bg-forma-muted font-semibold text-forma-text transition-colors"
              >
                {savingDims ? 'Saving…' : 'Save Dimensions'}
              </button>
            </form>
          )}

          {/* Card: iOS AR Quick Look (.USDZ Sidecar) */}
          {!product.isDemo && (
            <div className="bg-forma-surface rounded-xl border border-forma-border p-5 card-shadow space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <h3 className="font-bold uppercase tracking-wider text-forma-text-secondary flex items-center gap-1.5">
                  <Smartphone className="w-3.5 h-3.5 text-forma-accent" />
                  <span>iOS Quick Look (.USDZ)</span>
                </h3>
                {usdzUrl && (
                  <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                    Ready
                  </span>
                )}
              </div>
              <p className="text-[11px] text-forma-text-secondary leading-snug">
                Attach a `.usdz` companion file for native Apple AR Quick Look on iPhone &amp; iPad Safari.
              </p>
              <input
                ref={usdzFileInputRef}
                type="file"
                accept=".usdz,model/vnd.usdz+zip"
                className="hidden"
                onChange={handleUploadUsdz}
              />
              <button
                type="button"
                onClick={() => usdzFileInputRef.current?.click()}
                disabled={isUploadingUsdz}
                className="w-full py-2 rounded-lg border border-forma-border hover:bg-forma-muted font-semibold text-forma-text transition-colors"
              >
                {isUploadingUsdz ? 'Uploading USDZ…' : usdzUrl ? 'Replace .USDZ File' : 'Upload .USDZ File'}
              </button>
            </div>
          )}

          {/* Card: Storage & Specs */}
          <div className="bg-forma-surface rounded-xl border border-forma-border p-5 card-shadow space-y-2.5 text-xs">
            <h3 className="font-bold uppercase tracking-wider text-forma-text-secondary">
              Asset Details
            </h3>
            <div className="space-y-1.5 text-forma-text">
              <div className="flex justify-between py-1 border-b border-forma-border">
                <span className="text-forma-text-secondary">Storage</span>
                <span className="font-mono font-medium uppercase">{asset.storageProvider || 'postgres'}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-forma-border">
                <span className="text-forma-text-secondary">Size</span>
                <span className="font-mono font-medium">{(asset.fileSize / 1024).toFixed(0)} KB</span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-forma-text-secondary">Version</span>
                <span className="font-mono font-medium">v{asset.assetVersion || 1}</span>
              </div>
            </div>
          </div>

          {/* Card: Model Details & Category */}
          <div className="bg-forma-surface rounded-xl border border-forma-border p-5 card-shadow space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="font-bold uppercase tracking-wider text-forma-text-secondary flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5 text-forma-accent" />
                <span>Model Category</span>
              </h3>
              {isUpdatingCategory && (
                <span className="text-[11px] text-forma-accent font-medium animate-pulse">Saving...</span>
              )}
            </div>

            <select
              id="modelCategorySelect"
              value={category || ''}
              onChange={(e) => handleCategoryChange(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-forma-border bg-forma-surface text-forma-text focus:outline-none focus:ring-1 focus:ring-forma-accent text-xs capitalize"
            >
              <option value="">Uncategorized</option>
              {PRODUCT_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat.charAt(0).toUpperCase() + cat.slice(1)}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Separate Wall AR Modal */}
      <WallARModal
        isOpen={showWallAR}
        onClose={() => setShowWallAR(false)}
        modelUrl={modelServeUrl}
        usdzUrl={usdzUrl}
        posterUrl={posterUrl}
        productName={product.name}
        dimensions={activeDimensions}
        baseDimensions={baseDimensions}
        selectedFinish={selectedFinish}
        sizeVariants={product.sizeVariants || null}
        selectedSize={selectedSize}
        onSelectSize={setSelectedSize}
      />
    </div>
  );
}
