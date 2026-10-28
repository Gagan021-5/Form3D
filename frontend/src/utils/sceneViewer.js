/** Build Google's documented web intent for Android Scene Viewer. */
export function buildSceneViewerIntent(modelUrl, title, fallbackUrl) {
  const model = new URL(modelUrl, window.location.origin);
  if (model.protocol !== 'https:') return null;

  // Never auto-launch AR again if Play Services redirects to this fallback.
  const fallback = new URL(fallbackUrl, window.location.origin);
  fallback.searchParams.delete('ar');
  const query = new URLSearchParams({
    file: model.href,
    mode: 'ar_preferred',
    resizable: 'true',
    title: String(title || '3D model').slice(0, 60),
  });
  return `intent://arvr.google.com/scene-viewer/1.0?${query.toString()}#Intent;scheme=https;package=com.google.android.googlequicksearchbox;action=android.intent.action.VIEW;S.browser_fallback_url=${encodeURIComponent(fallback.href)};end;`;
}
