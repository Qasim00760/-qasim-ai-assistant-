import asyncio

from fastapi import APIRouter, Request, Response
from pydantic import BaseModel, Field

from app.core import auth
from app.core.config import get_settings
from app.core.errors import AppError

router = APIRouter(tags=["auth"])


def _client(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for", "")
    return fwd.split(",")[0].strip() or (request.client.host if request.client else "unknown")


def _secure(request: Request) -> bool:
    return request.url.scheme == "https" or request.headers.get("x-forwarded-proto", "") == "https"


@router.get("/auth/status", summary="Is a password needed, and is this browser logged in?")
def status(request: Request):
    return {"required": auth.required(), "authenticated": (not auth.required()) or auth.valid_token(request.cookies.get(auth.COOKIE))}


class Login(BaseModel):
    password: str = Field(..., min_length=1, max_length=200)


@router.post("/auth/login", summary="Log in with the site password")
async def login(body: Login, request: Request, response: Response):
    if not auth.required():
        return {"authenticated": True}
    who = _client(request)
    if auth.too_many_attempts(who):
        raise AppError("Too many wrong passwords. Wait 15 minutes and try again.", code="too_many_attempts", status_code=429)
    if not auth.check_password(body.password):
        auth.record_failure(who)
        await asyncio.sleep(0.7)
        raise AppError("Wrong password.", code="wrong_password", status_code=401)
    auth.clear_failures(who)
    response.set_cookie(
        auth.COOKIE,
        auth.make_token(),
        max_age=get_settings().session_days * 86400,
        httponly=True,
        secure=_secure(request),
        samesite="lax",
        path="/",
    )
    return {"authenticated": True}


@router.post("/auth/logout", summary="Log this browser out")
def logout(response: Response):
    response.delete_cookie(auth.COOKIE, path="/")
    return {"authenticated": False}
