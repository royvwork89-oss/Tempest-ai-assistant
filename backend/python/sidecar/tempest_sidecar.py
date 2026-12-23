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

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import video_jobs
import voice_jobs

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
IMAGE_CONFIG_DIR = os.environ.get("TEMPEST_SD15_CONFIG_DIR", "")
IMAGE_OUTPUT_DIR = os.environ.get("TEMPEST_IMAGE_OUTPUT_DIR", "")
MAX_IMAGE_PIXELS = 1024 * 1024
VIDEO_CONFIG_DIR = os.environ.get("TEMPEST_WAN_CONFIG_DIR", "")
VIDEO_OUTPUT_DIR = os.environ.get("TEMPEST_VIDEO_OUTPUT_DIR", "")
FFMPEG = os.environ.get("TEMPEST_FFMPEG", "")
VOICE_OUTPUT_DIR = os.environ.get("TEMPEST_VOICE_OUTPUT_DIR", "")
MAX_VOICE_ITEMS = 500
MAX_VIDEO_PIXELS = 1280 * 720

_lock = threading.Lock()
_state = {"model": None, "processor": None, "device": None, "last_used": 0.0, "load_ms": None}
_img = {"pipe": None, "path": None, "device": None, "last_used": 0.0, "load_ms": None}
_video = {"job": None}
_video_guard = threading.Lock()
_voice = {"job": None}


def _video_running() -> bool:
    job = _video["job"]
    return job is not None and job.status == "running"


def _voice_running() -> bool:
    job = _voice["job"]
    return job is not None and job.status == "running"


def _reject_if_video():
    if _video_running():
        raise HTTPException(status_code=409, detail="el motor está generando un video")
    if _voice_running():
        raise HTTPException(status_code=409, detail="el motor está generando una voz")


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


def _free_cuda():
    gc.collect()
    if "torch" in sys.modules:
        import torch

        if torch.cuda.is_available():
            torch.cuda.empty_cache()


def _unload_image() -> bool:
    if _img["pipe"] is None:
        return False
    _img.update(pipe=None, path=None, device=None, load_ms=None)
    _free_cuda()
    return True


def _gguf_architecture(path: str):
    key = b"general.architecture"
    try:
        with open(path, "rb") as handle:
            head = handle.read(4096)
    except OSError:
        return None
    at = head.find(key)
    if not head.startswith(b"GGUF") or at < 0:
        return None
    pos = at + len(key)
    if int.from_bytes(head[pos:pos + 4], "little") != 8:
        return None
    length = int.from_bytes(head[pos + 4:pos + 12], "little")
    return head[pos + 12:pos + 12 + length].decode("utf-8", "replace")


def _zimage_dir(model_path: str):
    if not model_path.lower().endswith(".gguf") or _gguf_architecture(model_path) != "lumina2":
        return None
    folder = os.path.dirname(model_path)
    needed = ("model_index.json", os.path.join("transformer", "config.json"))
    return folder if all(os.path.isfile(os.path.join(folder, name)) for name in needed) else None


def _load_image(model_path: str):
    if _img["pipe"] is not None and _img["path"] == model_path:
        return
    _unload_image()
    started = time.perf_counter()
    import torch

    cuda = torch.cuda.is_available()
    device = "cuda" if cuda else "cpu"
    folder = _zimage_dir(model_path)
    if folder:
        if not cuda:
            raise RuntimeError("Z-Image necesita una GPU NVIDIA")
        from diffusers import GGUFQuantizationConfig, ZImagePipeline, ZImageTransformer2DModel

        transformer = ZImageTransformer2DModel.from_single_file(
            model_path, config=folder, subfolder="transformer",
            quantization_config=GGUFQuantizationConfig(compute_dtype=torch.bfloat16),
            torch_dtype=torch.bfloat16, local_files_only=True,
        )
        pipe = ZImagePipeline.from_pretrained(
            folder, transformer=transformer, torch_dtype=torch.bfloat16, local_files_only=True,
        )
        pipe.set_progress_bar_config(disable=True)
        pipe.enable_model_cpu_offload()
    else:
        from diffusers import StableDiffusionPipeline

        pipe = StableDiffusionPipeline.from_single_file(
            model_path,
            config=IMAGE_CONFIG_DIR,
            local_files_only=True,
            torch_dtype=torch.float16 if cuda else torch.float32,
            safety_checker=None,
            feature_extractor=None,
            requires_safety_checker=False,
        )
        pipe.set_progress_bar_config(disable=True)
        pipe.enable_attention_slicing()
        pipe.to(device)
    _img.update(pipe=pipe, path=model_path, device=device, load_ms=int((time.perf_counter() - started) * 1000))


def _set_scheduler(pipe, name: str):
    from diffusers import DPMSolverMultistepScheduler, EulerAncestralDiscreteScheduler

    if name == "euler_a":
        pipe.scheduler = EulerAncestralDiscreteScheduler.from_config(pipe.scheduler.config)
    elif name == "dpmpp_2m":
        pipe.scheduler = DPMSolverMultistepScheduler.from_config(pipe.scheduler.config)


def _safe_output_path(output_path: str, base: str = IMAGE_OUTPUT_DIR, extension: str = ".png") -> str:
    root = os.path.realpath(base) if base else ""
    target = os.path.realpath(output_path)
    try:
        inside = bool(root) and os.path.commonpath([root, target]) == root
    except ValueError:
        inside = False
    if not inside or not target.lower().endswith(extension):
        raise HTTPException(status_code=400, detail="la ruta de salida no está permitida")
    return target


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
        if IDLE_SECONDS > 0 and _img["pipe"] is not None and time.time() - _img["last_used"] > IDLE_SECONDS:
            if _lock.acquire(blocking=False):
                try:
                    if _img["pipe"] is not None and time.time() - _img["last_used"] > IDLE_SECONDS:
                        _unload_image()
                        print(f"[sidecar] modelo de imagen descargado por inactividad ({IDLE_SECONDS} s)", flush=True)
                finally:
                    _lock.release()


class DescribeRequest(BaseModel):
    image_path: str = Field(min_length=1, max_length=4096)
    question: str = Field(default="", max_length=4000)
    language: str = Field(default="es", max_length=8)
    max_new_tokens: int = Field(default=512, ge=1, le=2048)
    temperature: float = Field(default=0.0, ge=0.0, le=2.0)
    repetition_penalty: float = Field(default=1.05, ge=0.5, le=2.0)


class GenerateRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=2000)
    negative_prompt: str = Field(default="", max_length=2000)
    model_path: str = Field(min_length=1, max_length=4096)
    output_path: str = Field(min_length=1, max_length=4096)
    steps: int = Field(default=20, ge=1, le=150)
    guidance_scale: float = Field(default=7.5, ge=1, le=30)
    width: int = Field(default=512, ge=256, le=1024, multiple_of=8)
    height: int = Field(default=512, ge=256, le=1024, multiple_of=8)
    seed: int = Field(default=-1, ge=-1, le=2147483647)
    scheduler: str = Field(default="default", pattern="^(default|euler_a|dpmpp_2m)$")


class AudioRequest(BaseModel):
    model_path: str = Field(min_length=1, max_length=4096)
    vae_path: str = Field(min_length=1, max_length=4096)
    synchformer_path: str = Field(min_length=1, max_length=4096)
    clip_dir: str = Field(min_length=1, max_length=4096)
    vocoder_dir: str = Field(min_length=1, max_length=4096)
    steps: int = Field(default=25, ge=1, le=100)
    cfg_strength: float = Field(default=4.5, ge=1, le=15)
    negative_prompt: str = Field(default="music, speech", max_length=2000)
    seed: int = Field(default=-1, ge=-1, le=2147483647)


class VoiceItem(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    text: str = Field(min_length=1, max_length=1500)
    language: str = Field(pattern="^[a-z]{2}$")
    output_path: str = Field(min_length=1, max_length=4096)


class VoiceRequest(BaseModel):
    job_id: str = Field(default="", pattern="^([0-9a-f]{32})?$")
    model_dir: str = Field(min_length=1, max_length=4096)
    reference_path: Optional[str] = Field(default=None, max_length=4096)
    items: list[VoiceItem] = Field(min_length=1, max_length=MAX_VOICE_ITEMS)
    exaggeration: float = Field(default=0.5, ge=0.25, le=2.0)
    cfg_weight: float = Field(default=0.0, ge=0.0, le=1.0)
    temperature: float = Field(default=0.8, ge=0.05, le=5.0)
    seed: int = Field(default=-1, ge=-1, le=2147483647)


class VideoRequest(BaseModel):
    job_id: str = Field(default="", pattern="^([0-9a-f]{32})?$")
    prompt: str = Field(min_length=1, max_length=2000)
    negative_prompt: str = Field(default="", max_length=2000)
    transformer_path: str = Field(min_length=1, max_length=4096)
    text_encoder_path: str = Field(min_length=1, max_length=4096)
    vae_path: str = Field(min_length=1, max_length=4096)
    output_path: str = Field(min_length=1, max_length=4096)
    width: int = Field(default=512, ge=256, le=1280, multiple_of=16)
    height: int = Field(default=288, ge=256, le=1280, multiple_of=16)
    frames: int = Field(default=33, ge=5, le=121)
    fps: int = Field(default=16, ge=1, le=60)
    steps: int = Field(default=25, ge=1, le=100)
    guidance_scale: float = Field(default=5.0, ge=1, le=30)
    flow_shift: float = Field(default=3.0, ge=0.5, le=20)
    seed: int = Field(default=-1, ge=-1, le=2147483647)
    audio: Optional[AudioRequest] = None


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
        "image_loaded": _img["pipe"] is not None,
        "video_running": _video_running(),
        "voice_running": _voice_running(),
        "device": _state["device"],
        "idle_seconds": IDLE_SECONDS,
        "max_pixels": MAX_PIXELS,
        "cuda": _cuda_info(),
    }


@app.post("/v1/vision/describe", dependencies=[Depends(_check_token)])
def describe(body: DescribeRequest):
    _reject_if_video()
    image = _open_image(body.image_path)
    prompt = body.question.strip() or (
        "Describe this image briefly." if body.language == "en" else "Describe brevemente esta imagen en español."
    )
    with _lock:
        _unload_image()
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
                sampling = {"do_sample": True, "temperature": body.temperature} if body.temperature > 0 else {"do_sample": False}
                output = model.generate(
                    **inputs, max_new_tokens=body.max_new_tokens, repetition_penalty=body.repetition_penalty, **sampling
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


@app.post("/v1/image/generate", dependencies=[Depends(_check_token)])
def generate_image(body: GenerateRequest):
    _reject_if_video()
    if body.width * body.height > MAX_IMAGE_PIXELS:
        raise HTTPException(status_code=422, detail="el tamaño de la imagen supera 1024 x 1024 píxeles")
    zimage = _zimage_dir(body.model_path) is not None
    if not os.path.isfile(body.model_path) or not (zimage or body.model_path.lower().endswith(".safetensors")):
        raise HTTPException(status_code=400, detail="el modelo de imagen no existe o no es .safetensors ni Z-Image")
    if not zimage and (not IMAGE_CONFIG_DIR or not os.path.isfile(os.path.join(IMAGE_CONFIG_DIR, "model_index.json"))):
        raise HTTPException(status_code=400, detail="faltan los archivos de configuración de Stable Diffusion")
    target = _safe_output_path(body.output_path)
    with _lock:
        _unload()
        was_loaded = _img["pipe"] is not None and _img["path"] == body.model_path
        try:
            _load_image(body.model_path)
        except Exception as err:
            _unload_image()
            raise HTTPException(status_code=500, detail=f"no se pudo cargar el modelo de imagen: {err}")
        import torch

        pipe = _img["pipe"]
        device = _img["device"]
        seed = body.seed if body.seed >= 0 else int.from_bytes(os.urandom(4), "big") & 0x7FFFFFFF
        if torch.cuda.is_available():
            torch.cuda.reset_peak_memory_stats()
        started = time.perf_counter()
        try:
            if not zimage:
                _set_scheduler(pipe, body.scheduler)
            generator = torch.Generator(device=device).manual_seed(seed)
            with torch.inference_mode():
                result = pipe(
                    prompt=body.prompt,
                    negative_prompt=body.negative_prompt or None,
                    num_inference_steps=body.steps,
                    guidance_scale=0.0 if zimage else body.guidance_scale,
                    width=body.width,
                    height=body.height,
                    generator=generator,
                )
        except torch.cuda.OutOfMemoryError:
            _unload_image()
            raise HTTPException(status_code=507, detail="la GPU no tiene memoria suficiente para generar la imagen")
        generate_ms = int((time.perf_counter() - started) * 1000)
        os.makedirs(os.path.dirname(target), exist_ok=True)
        result.images[0].save(target, format="PNG")
        peak = int(torch.cuda.max_memory_allocated()) if torch.cuda.is_available() else None
        _img["last_used"] = time.time()
        return {
            "ok": True,
            "output_path": target,
            "seed": seed,
            "steps": body.steps,
            "image": {"width": body.width, "height": body.height},
            "model": os.path.basename(body.model_path),
            "device": device,
            "timings": {"load_ms": None if was_loaded else _img["load_ms"], "generate_ms": generate_ms},
            "vram_peak_bytes": peak,
        }


@app.post("/v1/unload", dependencies=[Depends(_check_token)])
def unload():
    if _video_running() or _voice_running():
        return {"ok": True, "unloaded": False, "busy": True}
    with _lock:
        vision = _unload()
        image = _unload_image()
        return {"ok": True, "unloaded": vision or image}


def _run_video(job):
    with _lock:
        _unload()
        _unload_image()
        video_jobs.run(job, VIDEO_CONFIG_DIR, FFMPEG)


def _run_voice(job):
    with _lock:
        _unload()
        _unload_image()
        voice_jobs.run(job)


def _find_voice(job_id: str):
    job = _voice["job"]
    if job is None or job.id != job_id:
        raise HTTPException(status_code=404, detail="ese trabajo de voz no existe")
    return job


@app.post("/v1/voice/jobs", dependencies=[Depends(_check_token)])
def create_voice(body: VoiceRequest):
    if not voice_jobs.files_ready(body.model_dir):
        raise HTTPException(status_code=400, detail="faltan archivos del modelo de voz")
    if body.reference_path and not os.path.isfile(body.reference_path):
        raise HTTPException(status_code=400, detail="no se encontró el audio de referencia")
    params = body.model_dump()
    for item in params["items"]:
        if item["language"] not in voice_jobs.LANGUAGES:
            raise HTTPException(status_code=422, detail=f"idioma sin voz: {item['language']}")
        item["output_path"] = _safe_output_path(item["output_path"], VOICE_OUTPUT_DIR, ".wav")
    with _video_guard:
        _reject_if_video()
        job = voice_jobs.VoiceJob(params)
        _voice["job"] = job
        threading.Thread(target=_run_voice, args=(job,), daemon=True).start()
    return {"ok": True, "job_id": job.id}


@app.get("/v1/voice/jobs/{job_id}", dependencies=[Depends(_check_token)])
def voice_status(job_id: str):
    return {"ok": True, **_find_voice(job_id).view()}


@app.post("/v1/voice/jobs/{job_id}/cancel", dependencies=[Depends(_check_token)])
def cancel_voice(job_id: str):
    job = _find_voice(job_id)
    job.cancel_requested.set()
    return {"ok": True, **job.view()}


def _find_job(job_id: str):
    job = _video["job"]
    if job is None or job.id != job_id:
        raise HTTPException(status_code=404, detail="ese trabajo de video no existe")
    return job


@app.post("/v1/video/jobs", dependencies=[Depends(_check_token)])
def create_video(body: VideoRequest):
    if body.width * body.height > MAX_VIDEO_PIXELS:
        raise HTTPException(status_code=422, detail="el tamaño del video supera 1280 x 720 píxeles")
    if (body.frames - 1) % 4:
        raise HTTPException(status_code=422, detail="el número de fotogramas debe ser 4k + 1 (17, 33, 49...)")
    gguf_folder = None
    if _gguf_architecture(body.transformer_path) == "wan":
        gguf_folder = video_jobs.model_folder(body.transformer_path)
    if gguf_folder and (body.width % 32 or body.height % 32):
        raise HTTPException(status_code=422, detail="Wan 2.2 necesita ancho y alto múltiplos de 32")
    for path in (body.transformer_path, body.text_encoder_path, body.vae_path):
        valid = path.lower().endswith(".safetensors") or (gguf_folder and path == body.transformer_path)
        if not os.path.isfile(path) or not valid:
            raise HTTPException(status_code=400, detail="falta una pieza del modelo de video o no es compatible")
    if not gguf_folder and not video_jobs.config_ready(VIDEO_CONFIG_DIR):
        raise HTTPException(status_code=400, detail="faltan los archivos de configuración de Wan")
    if not FFMPEG or not os.path.isfile(FFMPEG):
        raise HTTPException(status_code=400, detail="no se encontró ffmpeg")
    params = body.model_dump()
    params["output_path"] = _safe_output_path(body.output_path, VIDEO_OUTPUT_DIR, ".mp4")
    with _video_guard:
        _reject_if_video()
        job = video_jobs.VideoJob(params)
        _video["job"] = job
        threading.Thread(target=_run_video, args=(job,), daemon=True).start()
    return {"ok": True, "job_id": job.id}


@app.get("/v1/video/jobs/{job_id}", dependencies=[Depends(_check_token)])
def video_status(job_id: str):
    return {"ok": True, **_find_job(job_id).view()}


@app.post("/v1/video/jobs/{job_id}/cancel", dependencies=[Depends(_check_token)])
def cancel_video(job_id: str):
    job = _find_job(job_id)
    job.cancel_requested.set()
    return {"ok": True, **job.view()}


def main():
    if not TOKEN or PORT <= 0 or not MODEL_DIR:
        print("[sidecar] faltan TEMPEST_SIDECAR_TOKEN, TEMPEST_SIDECAR_PORT o TEMPEST_VISION_MODEL_DIR", file=sys.stderr)
        sys.exit(2)
    threading.Thread(target=_watchdog, daemon=True).start()
    uvicorn.run(app, host="127.0.0.1", port=PORT, log_level="warning", access_log=False)


if __name__ == "__main__":
    main()
