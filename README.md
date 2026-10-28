
# Qibo3D

## Keep uploaded and generated models on Render

The backend stores GLB models and source images on its local filesystem. Render's
default filesystem is temporary, so a deploy or service restart can remove those
files while PostgreSQL still contains the asset records. The viewer then gets a
404 when it requests `/api/v1/assets/:id/serve`.

For the `formback-69en` Render backend service:

1. Add a persistent disk and set its mount path to `/var/data`.
2. In the service environment, set `DATA_DIR` to `/var/data`.
3. Redeploy the backend so it starts using the mounted disk.

The backend uses `DATA_DIR` for both uploaded images and GLB files. A disk only
protects files written after it is mounted; an asset already missing from the
temporary filesystem cannot be reconstructed from its database record. Upload
that GLB again after setting up the disk.
