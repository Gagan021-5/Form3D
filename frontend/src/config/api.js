/**
 * Qibo3D Centralized API Configuration & Endpoints Registry
 */

const rawApiUrl = import.meta.env?.VITE_API_URL || '';

function resolveApiOrigin() {
  if (rawApiUrl) {
    return rawApiUrl.replace(/\/+$/, '');
  }
  if (typeof window !== 'undefined' && window.location.hostname.includes('onrender.com')) {
    return 'https://formback-69en.onrender.com';
  }
  return '';
}

export const API_ORIGIN = resolveApiOrigin();
export const API_BASE_URL = API_ORIGIN ? `${API_ORIGIN}/api/v1` : '/api/v1';

export const ENDPOINTS = {
  // Products
  products: (query = '') => `${API_BASE_URL}/products${query ? `?${query}` : ''}`,
  product: (id) => `${API_BASE_URL}/products/${id}`,
  productImage: (id) => `${API_BASE_URL}/products/${id}/image`,
  uploadProductImage: (id) => `${API_BASE_URL}/products/${id}/upload`,
  productAssets: (id) => `${API_BASE_URL}/products/${id}/assets`,

  // Model Uploads
  uploadModel: () => `${API_BASE_URL}/products/upload-model`,
  uploadProductModel: (id) => `${API_BASE_URL}/products/${id}/upload-model`,

  // 3D Generation Tasks
  createGeneration: (productId) => `${API_BASE_URL}/products/${productId}/generations`,
  generation: (id) => `${API_BASE_URL}/generations/${id}`,
  retryGeneration: (id) => `${API_BASE_URL}/generations/${id}/retry`,

  // Model Assets
  assetDownload: (id) => `${API_BASE_URL}/assets/${id}/download`,
  assetServe: (id, version) =>
    `${API_BASE_URL}/assets/${id}/serve${version ? `?v=${encodeURIComponent(version)}` : ''}`,
  assetUsdz: (id) => `${API_BASE_URL}/assets/${id}/usdz`,
  uploadAssetUsdz: (id) => `${API_BASE_URL}/assets/${id}/usdz`,
  deleteAsset: (id) => `${API_BASE_URL}/assets/${id}`,

  // Shopify Integration
  shopifyResolve: () => `${API_BASE_URL}/shopify/resolve`,
  shopifyGenerate: () => `${API_BASE_URL}/shopify/generate`,

  // System
  health: API_ORIGIN ? `${API_ORIGIN}/health` : '/health',
};

export default {
  API_ORIGIN,
  API_BASE_URL,
  ENDPOINTS,
};
