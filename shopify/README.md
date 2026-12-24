# Qibo3D — QIBO Shopify Store Integration Guide

This guide describes how to connect your **QIBO** Shopify product pages (`qibo.in`) to **Qibo3D** with two separate, lazy-loaded customer actions:
1. **Explore in 3D** — Opens an on-demand 3D viewer modal (360° rotation, relief depth presets, frame finishes, size variants). Zero `.glb` or WebGL bytes download until clicked.
2. **View on Your Wall** — Launches the separate Wall AR / Room Photo / QR handoff experience.

---

## 1. Quick Setup in Shopify Theme

### Step A: Add the Liquid Snippet
1. In your Shopify Admin, go to **Online Store** → **Themes**.
2. On your active theme, click **…** → **Edit code**.
3. Under **Snippets**, create `qibo3d-view-in-room` (`qibo3d-view-in-room.liquid`).
4. Paste [`shopify/snippets/qibo3d-view-in-room.liquid`](./snippets/qibo3d-view-in-room.liquid) and click **Save**.

### Step B: Render on Your Product Page
In `sections/main-product.liquid` or `snippets/buy-buttons.liquid`, render the snippet below/above your Add to Cart buttons:

```liquid
{% render 'qibo3d-view-in-room',
  product: product,
  qibo3d_url: 'https://formfrontend-y2kp.onrender.com',
  qibo3d_product_id: product.metafields.qibo3d.product_id
%}
```

- **Recommended (Direct Qibo3D Product UUID):** Store your Qibo3D product UUID in a Shopify product metafield `qibo3d.product_id`. **Explore in 3D** loads `/embed/<uuid>?autoload=1` inside an on-demand modal, and **View on Your Wall** opens `/view/<uuid>?mode=ar`.
- **Fallback (Shopify Image Resolution):** If `qibo3d.product_id` is blank, it routes to `/shopify/preview` using `product.id`, `title`, and `featured_image`.

---

## 2. Performance & Security Best Practices
- **Lazy Loading:** The Shopify product page renders only two lightweight HTML buttons (<3 KB). The `<model-viewer>` script and optimized `.glb` (2–5 MB Draco + WebP) load only when the customer clicks **Explore in 3D** or **View on Your Wall**.
- **S3 + CloudFront CDN:** Configure `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, and `CDN_BASE_URL` on your backend so large models stream from CDN rather than PostgreSQL.
- **Origin Protection:** Set `ALLOWED_EMBED_ORIGINS=https://www.qibo.in,https://qibo.in,https://formfrontend-y2kp.onrender.com` on the backend to restrict asset embedding if desired.
- **iOS Quick Look:** Attach a `.usdz` companion file via **Upload .USDZ File** on the product's Viewer Details page (`POST /api/v1/assets/:id/usdz`) for native iOS Safari Quick Look.
