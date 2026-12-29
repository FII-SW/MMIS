"""Static file mount that refuses private folders (they are served by authenticated endpoints instead)."""
import os

from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException


class ProtectedStaticFiles(StaticFiles):
    """Serves /uploads, but never the folders below. Calibration certificates and ticket proof
    are only available through signed-in download endpoints."""

    PRIVATE_FOLDERS = ("calibration", "tickets")

    async def get_response(self, path, scope):
        top = os.path.normpath(path).replace("\\", "/").lstrip("/").split("/", 1)[0].lower()
        if top in self.PRIVATE_FOLDERS:
            raise HTTPException(status_code=404)
        return await super().get_response(path, scope)
