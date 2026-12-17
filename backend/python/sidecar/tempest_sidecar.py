import ctypes
import gc
import hmac
import os
import sys
import threading
import time
from typing import Optional

import uvicorn
from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

SERVICE = "tempest-python-sidecar"
API_VERSION = "1"

TOKEN = os.environ.get("TEMPEST_SIDECAR_TOKEN", "")
PORT = int(os.environ.get("TEMPEST_SIDECAR_PORT", "0") or 0)
MODEL_DIR = os.environ.get("TEMPEST_VISION_MODEL_DIR", "")
MODEL_NAME = os.environ.get("TEMPEST_VISION_MODEL_NAME", "")
IDLE_SECONDS = int(os.environ.get("TEMPEST_IDLE_SECONDS", "300") or 300)
MAX_PIXELS = int(os.environ.get("TEMPEST_MAX_PIXELS", str(1024 * 1024)) or 1024 * 1024)
MIN_PIXELS = int(os.environ.get("TEMPEST_MIN_PIXELS", str(256 * 256)) or 256 * 256)
PARENT_PID = int(os.environ.get("TEMPEST_PARENT_PID", "0") or 0)

_lock = threading.Lock()
_state = {"model": None, "processor": None, "device": None, "last_used": 0.0, "load_ms": None}


def _parent_alive(pid: int) -> bool:
    if pid <= 0:
        return True
    if os.name == "nt":
        kernel32 = ctypes.windll.kernel32
        handle = kernel32.OpenProcess(0x1000, False, pid)
        if not handle:
            return False
        code = ctypes.c_ulong()
        ok = kernel32.GetExitCodeProcess(handle, ctypes.byref(code))
        kernel32.CloseHandle(handle)
        return bool(ok) and code.value == 259
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


def _check_token(authorization: Optional[str] = Header(default=None)):
    expected = f"Bearer {TOKEN}"
    if not TOKEN or not authorization or not hmac.compare_digest(authorization.encode(), expected.encode()):
        raise HTTPException(status_code=401, detail="token inválido")


def _cuda_info():
    if "torch" not in sys.modules:
        return None
    import torch

    if not torch.cuda.is_available():
        return {"available": False}
    free, total = torch.cuda.mem_get_info()
    return {
        "available": True,
        "name": torch.cuda.get_device_name(0),
        "allocated_bytes": int(torch.cuda.memory_allocated()),
        "reserved_bytes": int(torch.cuda.memory_reserved()),
        "free_bytes": int(free),
        "total_bytes": int(total),
    }


def _load():
    if _state["model"] is not None:
        return
    started = time.perf_counter()
    import torch
    from transformers import AutoProcessor, Qwen3VLForConditionalGeneration

    cuda = torch.cuda.is_available()
    device = "cuda" if cuda else "cpu"
    model = Qwen3VLForConditionalGeneration.from_pretrained(
        MODEL_DIR,
        dtype=torch.bfloat16 if cuda else torch.float32,
        local_files_only=True,
    )
    model.to(device)
    model.eval()
    processor = AutoProcessor.from_pretrained(MODEL_DIR, local_files_only=True)
    processor.image_processor.size = {"longest_edge": MAX_PIXELS, "shortest_edge": MIN_PIXELS}
    _state.update(model=model, processor=processor, device=device, load_ms=int((time.perf_counter() - started) * 1000))


def _unload() -> bool:
    if _state["model"] is None:
        return False
    _state.update(model=None, processor=None, device=None, load_ms=None)
    gc.collect()
    if "torch" in sys.modules:
        import torch

        if torch.cuda.is_available():
            torch.cuda.empty_cache()
    return True


def _open_image(image_path: str):
    from PIL import Image

    if not os.path.isfile(image_path):
        raise HTTPException(status_code=400, detail="la imagen no existe")
    try:
        image = Image.open(image_path)
        image.load()
    except Exception as err:
        raise HTTPException(status_code=400, detail=f"no se pudo abrir la imagen: {err}")
    image = image.convert("RGB")
    pixels = image.width * image.height
    if pixels > MAX_PIXELS:
        factor = (MAX_PIXELS / pixels) ** 0.5
        image = image.resize((max(1, int(image.width * factor)), max(1, int(image.height * factor))))
    return image


def _watchdog():
    while True:
        time.sleep(10)
        if not _parent_alive(PARENT_PID):
            os._exit(0)
        if IDLE_SECONDS > 0 and _state["model"] is not None and time.time() - _state["last_used"] > IDLE_SECONDS:
            if _lock.acquire(blocking=False):
                try:
                    if _state["model"] is not None and time.time() - _state["last_used"] > IDLE_SECONDS:
                        _unload()
                        print(f"[sidecar] modelo descargado por inactividad ({IDLE_SECONDS} s)", flush=True)
                finally:
                    _lock.release()


class DescribeRequest(BaseModel):
    image_path: str = Field(min_length=1, max_length=4096)
    question: str = Field(default="", max_length=4000)
    language: str = Field(default="es", max_length=8)
    max_new_tokens: int = Field(default=512, ge=1, le=2048)


app = FastAPI(title=SERVICE, docs_url=None, redoc_url=None, openapi_url=None)


@app.get("/v1/health", dependencies=[Depends(_check_token)])
def health():
    return {
        "ok": True,
        "service": SERVICE,
        "api": API_VERSION,
        "pid": os.getpid(),
        "python": sys.version.split()[0],
        "model": MODEL_NAME,
        "loaded": _state["model"] is not None,
        "device": _state["device"],
        "idle_seconds": IDLE_SECONDS,
        "max_pixels": MAX_PIXELS,
        "cuda": _cuda_info(),
    }


@app.post("/v1/vision/describe", dependencies=[Depends(_check_token)])
def describe(body: DescribeRequest):
    image = _open_image(body.image_path)
    prompt = body.question.strip() or (
        "Describe this image briefly." if body.language == "en" else "Describe brevemente esta imagen en español."
    )
    with _lock:
        was_loaded = _state["model"] is not None
        try:
            _load()
        except Exception as err:
            _unload()
            raise HTTPException(status_code=500, detail=f"no se pudo cargar el modelo: {err}")
        import torch

        model = _state["model"]
        processor = _state["processor"]
        if torch.cuda.is_available():
            torch.cuda.reset_peak_memory_stats()
        messages = [{"role": "user", "content": [{"type": "image", "image": image}, {"type": "text", "text": prompt}]}]
        started = time.perf_counter()
        try:
            inputs = processor.apply_chat_template(
                messages, tokenize=True, add_generation_prompt=True, return_dict=True, return_tensors="pt"
            ).to(model.device)
            with torch.inference_mode():
                output = model.generate(
                    **inputs, max_new_tokens=body.max_new_tokens, do_sample=False, repetition_penalty=1.05
                )
        except torch.cuda.OutOfMemoryError:
            _unload()
            raise HTTPException(status_code=507, detail="la GPU no tiene memoria suficiente para analizar la imagen")
        generate_ms = int((time.perf_counter() - started) * 1000)
        input_tokens = int(inputs["input_ids"].shape[1])
        new_tokens = output[0][input_tokens:]
        text = processor.decode(new_tokens, skip_special_tokens=True, clean_up_tokenization_spaces=False).strip()
        eos = model.generation_config.eos_token_id
        eos_ids = set(eos if isinstance(eos, (list, tuple)) else [eos])
        truncated = len(new_tokens) >= body.max_new_tokens and int(new_tokens[-1]) not in eos_ids
        peak = int(torch.cuda.max_memory_allocated()) if torch.cuda.is_available() else None
        _state["last_used"] = time.time()
        return {
            "ok": True,
            "description": text,
            "model": MODEL_NAME,
            "truncated": truncated,
            "device": _state["device"],
            "timings": {"load_ms": None if was_loaded else _state["load_ms"], "generate_ms": generate_ms},
            "tokens": {"input": input_tokens, "output": int(len(new_tokens))},
            "image": {"width": image.width, "height": image.height},
            "vram_peak_bytes": peak,
        }


@app.post("/v1/unload", dependencies=[Depends(_check_token)])
def unload():
    with _lock:
        return {"ok": True, "unloaded": _unload()}


def main():
    if not TOKEN or PORT <= 0 or not MODEL_DIR:
        print("[sidecar] faltan TEMPEST_SIDECAR_TOKEN, TEMPEST_SIDECAR_PORT o TEMPEST_VISION_MODEL_DIR", file=sys.stderr)
        sys.exit(2)
    threading.Thread(target=_watchdog, daemon=True).start()
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning", access_log=False)


if __name__ == "__main__":
    main()
