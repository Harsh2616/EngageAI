from fastapi import APIRouter

from app.api.v1 import auth_admin, classroom, engagement, health, privacy

api_router = APIRouter(prefix="/api")
api_router.include_router(health.router, tags=["health"])
api_router.include_router(auth_admin.router, tags=["auth-admin"])
api_router.include_router(privacy.router, tags=["privacy"])
api_router.include_router(engagement.router, tags=["engagement"])
api_router.include_router(classroom.router, tags=["classroom"])
