import { API_BASE_URL, ENDPOINTS } from '../config/api.js';

export class ApiError extends Error {
  constructor(message, code = 'API_ERROR', details = null) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.details = details;
  }
}

async function request(url, options = {}) {
  const fullUrl = url.startsWith('http') || url.startsWith('/api') ? url : `${API_BASE_URL}${url}`;
  let response;

  try {
    response = await fetch(fullUrl, {
      headers: {
        Accept: 'application/json',
        ...(options.headers || {}),
      },
      ...options,
    });
  } catch {
    throw new ApiError(
      'Unable to connect to server. Check your network or make sure the API is running.',
      'NETWORK_ERROR'
    );
  }

  let json;
  try {
    json = await response.json();
  } catch {
    throw new ApiError(
      `Unexpected server response (HTTP ${response.status})`,
      'PARSE_ERROR'
    );
  }

  if (!response.ok || !json.success) {
    const error = json.error;
    throw new ApiError(
      error?.message || `Request failed with status ${response.status}`,
      error?.code || 'REQUEST_FAILED',
      error?.details
    );
  }

  return json.data;
}

export const api = {
  // Products
  async getProducts(params = {}) {
    const query = new URLSearchParams();
    if (params.page) query.set('page', params.page.toString());
    if (params.pageSize) query.set('pageSize', params.pageSize.toString());
    if (params.search) query.set('search', params.search);
    if (params.status) query.set('status', params.status);

    const url = ENDPOINTS.products(query.toString());
    const res = await fetch(url);
    const json = await res.json();
    if (!res.ok || !json.success) {
      throw new ApiError(json.error?.message || 'Failed to fetch products', json.error?.code);
    }
    return json;
  },

  async getProduct(id) {
    return request(ENDPOINTS.product(id));
  },

  async createProduct(data) {
    return request(ENDPOINTS.products(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  },

  async updateProduct(id, data) {
    return request(ENDPOINTS.product(id), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  },

  async deleteProduct(id) {
    return request(ENDPOINTS.product(id), {
      method: 'DELETE',
    });
  },

  // Robust multipart/form-data upload helper
  async uploadFormData(url, formData, defaultErrorMsg) {
    let response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
        },
        body: formData,
      });
    } catch {
      throw new ApiError(
        'Unable to connect to backend server. If using Render free tier, the backend may be waking up from sleep (takes ~30-50s). Also verify VITE_API_URL in your Render Static Site environment settings.',
        'NETWORK_ERROR'
      );
    }

    let json;
    try {
      json = await response.json();
    } catch {
      if (response.status === 413) {
        throw new ApiError('File is too large for the server upload limit (HTTP 413).', 'FILE_TOO_LARGE');
      }
      throw new ApiError(
        `Unexpected server response (HTTP ${response.status})`,
        'PARSE_ERROR'
      );
    }

    if (!response.ok || !json.success) {
      throw new ApiError(
        json.error?.message || defaultErrorMsg,
        json.error?.code || 'UPLOAD_ERROR'
      );
    }

    return json.data;
  },

  // Upload 2D image to product
  async uploadProductImage(productId, file) {
    const formData = new FormData();
    formData.append('image', file);
    return this.uploadFormData(
      ENDPOINTS.uploadProductImage(productId),
      formData,
      'Failed to upload image'
    );
  },

  // Direct 3D Model (.glb) upload
  async uploadModel(file, metadata = {}) {
    const formData = new FormData();
    formData.append('model', file);
    if (metadata.name) formData.append('name', metadata.name);
    if (metadata.category) formData.append('category', metadata.category);
    if (metadata.widthCm) formData.append('widthCm', String(metadata.widthCm));
    if (metadata.heightCm) formData.append('heightCm', String(metadata.heightCm));
    if (metadata.depthCm) formData.append('depthCm', String(metadata.depthCm));
    if (metadata.frameFinishes) formData.append('frameFinishes', JSON.stringify(metadata.frameFinishes));
    if (metadata.sizeVariants) formData.append('sizeVariants', JSON.stringify(metadata.sizeVariants));

    return this.uploadFormData(
      ENDPOINTS.uploadModel(),
      formData,
      'Failed to upload 3D model'
    );
  },

  // Direct 3D Model (.glb) upload attached to an existing product
  async uploadProductModel(productId, file) {
    const formData = new FormData();
    formData.append('model', file);

    return this.uploadFormData(
      ENDPOINTS.uploadProductModel(productId),
      formData,
      'Failed to upload 3D model'
    );
  },

  // Attach iOS Quick Look .usdz sidecar to an asset
  async uploadAssetUsdz(assetId, file) {
    const formData = new FormData();
    formData.append('usdz', file);
    return this.uploadFormData(
      ENDPOINTS.uploadAssetUsdz(assetId),
      formData,
      'Failed to upload USDZ file'
    );
  },

  getProductImageUrl(productId) {
    return ENDPOINTS.productImage(productId);
  },

  // Generations
  async startGeneration(productId) {
    return request(ENDPOINTS.createGeneration(productId), {
      method: 'POST',
    });
  },

  async getGeneration(jobId) {
    return request(ENDPOINTS.generation(jobId));
  },

  async retryGeneration(jobId) {
    return request(ENDPOINTS.retryGeneration(jobId), {
      method: 'POST',
    });
  },

  // Assets
  getAssetServeUrl(asset) {
    if (typeof asset === 'string') {
      return ENDPOINTS.assetServe(asset);
    }
    if (asset?.cdnUrl) return asset.cdnUrl;
    return ENDPOINTS.assetServe(asset.id, asset.assetVersion);
  },

  getAssetUsdzUrl(asset) {
    if (!asset) return null;
    if (typeof asset === 'string') return null;
    if (asset.usdzUrl) {
      return asset.usdzUrl.startsWith('http')
        ? asset.usdzUrl
        : `${API_ORIGIN || ''}${asset.usdzUrl}`;
    }
    return null;
  },

  getAssetDownloadUrl(assetId) {
    return ENDPOINTS.assetDownload(assetId);
  },

  // Shopify
  async resolveShopifyProduct(data) {
    const res = await fetch(ENDPOINTS.shopifyResolve(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      throw new ApiError(json.error?.message || 'Failed to resolve Shopify product', json.error?.code);
    }
    return json;
  },

  async generateShopifyProduct(data) {
    const res = await fetch(ENDPOINTS.shopifyGenerate(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      throw new ApiError(json.error?.message || 'Failed to initiate Shopify 3D generation', json.error?.code);
    }
    return json;
  },
};
