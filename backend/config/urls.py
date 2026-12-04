from pathlib import Path

from django.conf import settings
from django.http import FileResponse, HttpResponse
from django.urls import include, path, re_path


def spa(request):
    """Serve the built React app for any non-API path (client-side routing)."""
    index = Path(settings.FRONTEND_DIST) / "index.html"
    if index.exists():
        return FileResponse(open(index, "rb"), content_type="text/html")
    return HttpResponse("Frontend not built. Run `npm run build` in /frontend.", status=404)


urlpatterns = [
    path("api/", include("routing.urls")),
    re_path(r"^(?!api/).*$", spa),
]
