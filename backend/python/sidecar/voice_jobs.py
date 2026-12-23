import gc
import os
import sys
import threading
import time
import types
import importlib.machinery
import uuid

from video_jobs import Cancelled

VENDOR_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "vendor")
REQUIRED_FILES = (
    "t3_mtl23ls_v3.safetensors", "s3gen_v3.safetensors", "ve.safetensors", "conds.pt",
    "grapheme_mtl_merged_expanded_v1.json",
)
LANGUAGES = (
    "ar", "da", "de", "el", "en", "es", "fi", "fr", "hi", "it",
    "ko", "ms", "nl", "no", "pl", "pt", "sv", "sw", "tr",
)


class VoiceJob:
    def __init__(self, params: dict):
        self.id = params.get("job_id") or uuid.uuid4().hex
        self.params = params
        self.status = "running"
        self.stage = "waiting"
        self.done = 0
        self.total = len(params["items"])
        self.error = None
        self.result = None
        self.started = time.perf_counter()
        self.finished = None
        self.cancel_requested = threading.Event()

    def enter(self, stage: str):
        self.check()
        self.stage = stage

    def check(self):
        if self.cancel_requested.is_set():
            raise Cancelled()

    def view(self) -> dict:
        return {
            "id": self.id,
            "status": self.status,
            "stage": self.stage,
            "done": self.done,
            "total": self.total,
            "elapsed_ms": int(((self.finished or time.perf_counter()) - self.started) * 1000),
            "cancel_requested": self.cancel_requested.is_set(),
            "error": self.error,
            "result": self.result,
        }


def files_ready(model_dir: str) -> bool:
    return bool(model_dir) and all(os.path.isfile(os.path.join(model_dir, name)) for name in REQUIRED_FILES)


def _simulate_missing_packages():
    if "pkg_resources" not in sys.modules:
        stub = types.ModuleType("pkg_resources")

        def resource_filename(package, name):
            import importlib
            return os.path.join(os.path.dirname(importlib.import_module(package).__file__), name)

        stub.resource_filename = resource_filename
        stub.__spec__ = importlib.machinery.ModuleSpec("pkg_resources", None)
        sys.modules["pkg_resources"] = stub
    if "onnx" not in sys.modules:
        stub = types.ModuleType("onnx")
        stub.__spec__ = importlib.machinery.ModuleSpec("onnx", None)
        sys.modules["onnx"] = stub


def _load_model(model_dir: str, device: str):
    os.environ.setdefault("HF_HUB_OFFLINE", "1")
    _simulate_missing_packages()
    if VENDOR_DIR not in sys.path:
        sys.path.insert(0, VENDOR_DIR)
    from safetensors.torch import load_file
    from chatterbox import mtl_tts as engine

    voice_encoder = engine.VoiceEncoder()
    voice_encoder.load_state_dict(load_file(os.path.join(model_dir, "ve.safetensors")), strict=False)
    voice_encoder.to(device).eval()
    t3 = engine.T3(engine.T3Config.multilingual())
    weights = load_file(os.path.join(model_dir, "t3_mtl23ls_v3.safetensors"))
    if "model" in weights:
        weights = weights["model"][0]
    t3.load_state_dict(weights, strict=False)
    t3.to(device).eval()
    s3gen = engine.S3Gen()
    s3gen.load_state_dict(load_file(os.path.join(model_dir, "s3gen_v3.safetensors")), strict=False)
    s3gen.to(device).eval()
    tokenizer = engine.MTLTokenizer(os.path.join(model_dir, "grapheme_mtl_merged_expanded_v1.json"))
    conds = engine.Conditionals.load(os.path.join(model_dir, "conds.pt"), map_location=None).to(device)
    return engine.ChatterboxMultilingualTTS(t3, s3gen, voice_encoder, tokenizer, device, conds=conds)


def _free():
    gc.collect()
    if "torch" in sys.modules:
        import torch

        if torch.cuda.is_available():
            torch.cuda.empty_cache()


TOKENS_PER_SECOND = 25
SLOWEST_CHARS_PER_SECOND = 8.0
MAX_ATTEMPTS = 3


def _token_cap(text: str) -> int:
    seconds = len(text) / SLOWEST_CHARS_PER_SECOND + 2.0
    return int(min(1000, max(75, seconds * TOKENS_PER_SECOND)))


def _speak(model, item, params):
    cap = _token_cap(item["text"])
    limit_seconds = cap / TOKENS_PER_SECOND - 0.2
    best = None
    capped = False
    for _ in range(MAX_ATTEMPTS):
        wav = model.generate(
            item["text"], item["language"],
            exaggeration=params["exaggeration"], cfg_weight=params["cfg_weight"],
            temperature=params["temperature"], max_new_tokens=cap,
        )
        samples = wav.squeeze(0).cpu().numpy()
        capped = len(samples) / model.sr >= limit_seconds
        if best is None or len(samples) < len(best):
            best = samples
        if not capped:
            break
    return best, capped


def _synthesize(job: VoiceJob) -> dict:
    import soundfile
    import torch

    params = job.params
    device = "cuda" if torch.cuda.is_available() else "cpu"
    job.enter("loading")
    started = time.perf_counter()
    model = _load_model(params["model_dir"], device)
    load_ms = int((time.perf_counter() - started) * 1000)
    reference = params.get("reference_path")
    if reference:
        job.enter("voice")
        model.prepare_conditionals(reference, exaggeration=params["exaggeration"])
    seed = params["seed"]
    if seed >= 0:
        torch.manual_seed(seed)
    job.enter("synthesizing")
    results = []
    for item in params["items"]:
        job.check()
        samples, capped = _speak(model, item, params)
        os.makedirs(os.path.dirname(item["output_path"]), exist_ok=True)
        soundfile.write(item["output_path"], samples, model.sr)
        results.append({"id": item["id"], "seconds": round(len(samples) / model.sr, 3), "capped": capped})
        job.done += 1
    peak = int(torch.cuda.max_memory_allocated()) if device == "cuda" else None
    return {"items": results, "sample_rate": model.sr, "load_ms": load_ms, "vram_peak_bytes": peak, "device": device}


def run(job: VoiceJob):
    status = "error"
    try:
        job.result = _synthesize(job)
        status = "done"
    except Cancelled:
        status = "cancelled"
    except Exception as err:
        out_of_memory = "torch" in sys.modules and isinstance(err, sys.modules["torch"].cuda.OutOfMemoryError)
        job.error = "la GPU no tiene memoria suficiente para generar la voz" if out_of_memory else str(err)[:500]
        print(f"[sidecar] la voz falló: {type(err).__name__}: {job.error}", flush=True)
    finally:
        _free()
        job.finished = time.perf_counter()
        job.status = status
