from fastapi import APIRouter, HTTPException

from app.services.campaign import CampaignContentError, load_phases

router = APIRouter(prefix="/api/campaign", tags=["campaign"])


@router.get("/phases")
async def list_phases():
    try:
        return {"phases": load_phases()}
    except CampaignContentError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
