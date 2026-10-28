
# Qibo3D

## Model storage on Render Free

Render's default filesystem is temporary. Uploaded and generated GLB bytes are
therefore stored in the PostgreSQL `model_asset_blobs` table as well as on local
disk. The API serves the database copy, so viewer links survive service restarts
and deploys without requiring a paid Render disk. Existing assets that were
already lost from the temporary filesystem must be uploaded again.
