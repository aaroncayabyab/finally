# backend/app/api/system.py
"""System routes: GET /api/health and the JSON 404 for unknown /api paths (PLAN.md §8)."""

from fastapi import APIRouter, HTTPException

router = APIRouter()


@router.get("/api/health")
async def health() -> dict[str, str]:
    """Health check for Docker and deployment."""
    return {"status": "ok"}


# Registered after every API router, so real routes win. Without it, a frontend build would
# answer unknown /api paths with an HTML 404 page. A wrong method on a known path also lands
# here and returns 404 rather than 405; PLAN.md does not specify 405.
api_not_found = APIRouter()


@api_not_found.api_route(
    "/api/{path:path}",
    methods=["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"],
    include_in_schema=False,
)
async def not_found(path: str) -> None:
    raise HTTPException(status_code=404, detail="Not Found")
