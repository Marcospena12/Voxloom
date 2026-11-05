import json
from typing import Any, AsyncGenerator, Dict, Optional
import httpx
from fastapi import APIRouter, Header, HTTPException, Query, Request, Response
from fastapi.responses import StreamingResponse

router = APIRouter(prefix="/api/llm", tags=["llm"])

DEFAULT_TIMEOUT = httpx.Timeout(120.0, connect=10.0)


def extract_endpoint_info(
    request: Request,
    body: Optional[Dict[str, Any]] = None,
    x_base_url: Optional[str] = None,
    x_api_key: Optional[str] = None,
    base_url_query: Optional[str] = None,
) -> tuple[str, Optional[str]]:
    """Resolves base_url and api_key from headers, body, or query parameters."""
    base_url = (
        x_base_url
        or base_url_query
        or (body.get("base_url") if body else None)
        or "http://localhost:11434/v1"
    )
    base_url = base_url.rstrip("/")

    api_key = (
        x_api_key
        or (body.get("api_key") if body else None)
        or request.headers.get("authorization", "").replace("Bearer ", "").strip()
        or None
    )

    return base_url, api_key


@router.post("/chat/completions")
async def chat_completions(
    request: Request,
    x_base_url: Optional[str] = Header(default=None, alias="x-base-url"),
    x_api_key: Optional[str] = Header(default=None, alias="x-api-key"),
    base_url: Optional[str] = Query(default=None),
):
    try:
        body: Dict[str, Any] = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON body")

    target_base_url, target_api_key = extract_endpoint_info(
        request=request,
        body=body,
        x_base_url=x_base_url,
        x_api_key=x_api_key,
        base_url_query=base_url,
    )

    # Clean custom fields before forwarding to upstream OpenAI-compatible API
    payload = {k: v for k, v in body.items() if k not in ("base_url", "api_key")}
    is_stream = bool(payload.get("stream", False))

    headers: Dict[str, str] = {"Content-Type": "application/json"}
    if target_api_key:
        headers["Authorization"] = f"Bearer {target_api_key}"

    target_url = f"{target_base_url}/chat/completions"

    if is_stream:
        async def event_generator() -> AsyncGenerator[bytes, None]:
            client = httpx.AsyncClient(timeout=httpx.Timeout(300.0, connect=10.0))
            try:
                async with client.stream(
                    "POST", target_url, headers=headers, json=payload
                ) as resp:
                    if resp.status_code != 200:
                        error_body = await resp.aread()
                        err_text = error_body.decode(errors="ignore")
                        msg = f"Upstream error {resp.status_code}: {err_text}"
                        yield f"data: {json.dumps({'error': msg})}\n\n".encode()
                        yield b"data: [DONE]\n\n"
                        return

                    async for chunk in resp.aiter_raw():
                        yield chunk
            except Exception as exc:
                yield f"data: {json.dumps({'error': str(exc)})}\n\n".encode()
                yield b"data: [DONE]\n\n"
            finally:
                await client.aclose()

        return StreamingResponse(
            event_generator(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            },
        )

    async with httpx.AsyncClient(timeout=DEFAULT_TIMEOUT) as client:
        try:
            resp = await client.post(target_url, headers=headers, json=payload)
            return Response(
                content=resp.content,
                status_code=resp.status_code,
                headers={"Content-Type": resp.headers.get("content-type", "application/json")},
            )
        except httpx.RequestError as exc:
            raise HTTPException(
                status_code=502,
                detail=f"Falha de conexão com o provedor de LLM em {target_url}: {str(exc)}",
            )


@router.get("/models")
async def list_models(
    request: Request,
    x_base_url: Optional[str] = Header(default=None, alias="x-base-url"),
    x_api_key: Optional[str] = Header(default=None, alias="x-api-key"),
    base_url: Optional[str] = Query(default=None),
):
    target_base_url, target_api_key = extract_endpoint_info(
        request=request,
        x_base_url=x_base_url,
        x_api_key=x_api_key,
        base_url_query=base_url,
    )

    headers: Dict[str, str] = {}
    if target_api_key:
        headers["Authorization"] = f"Bearer {target_api_key}"

    target_url = f"{target_base_url}/models"

    async with httpx.AsyncClient(timeout=DEFAULT_TIMEOUT) as client:
        try:
            resp = await client.get(target_url, headers=headers)
            return Response(
                content=resp.content,
                status_code=resp.status_code,
                headers={"Content-Type": resp.headers.get("content-type", "application/json")},
            )
        except httpx.RequestError as exc:
            raise HTTPException(
                status_code=502,
                detail=f"Falha ao listar modelos de {target_url}: {str(exc)}",
            )
