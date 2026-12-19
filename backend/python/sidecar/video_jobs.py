import gc
import json
import os
import subprocess
import sys
import threading
import time
import uuid

MAX_TOKENS = 512
TEXT_CONFIG = os.path.join("text_encoder", "config.json")
REQUIRED_CONFIG = ("model_index.json", TEXT_CONFIG, os.path.join("tokenizer", "tokenizer.json"))


class Cancelled(Exception):
    pass


class VideoJob:
    def __init__(self, params: dict):
        self.id = params.get("job_id") or uuid.uuid4().hex
        self.params = params
        self.status = "running"
        self.stage = "waiting"
        self.step = 0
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
            "step": self.step,
            "steps": self.params["steps"],
            "elapsed_ms": int(((self.finished or time.perf_counter()) - self.started) * 1000),
            "cancel_requested": self.cancel_requested.is_set(),
            "error": self.error,
            "result": self.result,
        }


def model_folder(transformer_path: str):
    if not transformer_path.lower().endswith(".gguf"):
        return None
    folder = os.path.dirname(transformer_path)
    return folder if config_ready(folder) else None


def config_ready(config_dir: str) -> bool:
    return bool(config_dir) and all(os.path.isfile(os.path.join(config_dir, name)) for name in REQUIRED_CONFIG)


def _free():
    gc.collect()
    if "torch" in sys.modules:
        import torch

        if torch.cuda.is_available():
            torch.cuda.empty_cache()


def _scaled_linear_class():
    import torch
    import torch.nn.functional as F
    from torch import nn

    class ScaledFP8Linear(nn.Module):
        def __init__(self, weight, scale):
            super().__init__()
            self.register_buffer("packed", weight)
            self.register_buffer("scale", scale)
            self.register_buffer("weight", torch.empty(0, dtype=torch.bfloat16))

        def forward(self, x):
            return F.linear(x, self.packed.to(x.dtype).mul_(self.scale.to(x.dtype)))

    return ScaledFP8Linear


def _load_text_encoder(path: str, config_dir: str):
    import torch
    from safetensors import safe_open
    from transformers import UMT5Config, UMT5EncoderModel

    config = UMT5Config.from_json_file(os.path.join(config_dir, TEXT_CONFIG))
    with torch.device("meta"):
        model = UMT5EncoderModel(config)
    plain, scaled = {}, {}
    with safe_open(path, framework="pt") as handle:
        for key in handle.keys():
            if key in ("scaled_fp8", "spiece_model") or key.endswith(".scale_weight"):
                continue
            tensor = handle.get_tensor(key)
            if tensor.dtype == torch.float8_e4m3fn:
                name = key[: -len(".weight")]
                scaled[name] = (tensor, handle.get_tensor(f"{name}.scale_weight").to(torch.float32))
            else:
                plain[key] = tensor.to(torch.bfloat16)
    linear = _scaled_linear_class()
    for name, (weight, scale) in scaled.items():
        parent, _, child = name.rpartition(".")
        setattr(model.get_submodule(parent), child, linear(weight, scale))
    if "shared.weight" not in plain:
        raise ValueError("el codificador de texto no es un umt5 compatible")
    plain.setdefault("encoder.embed_tokens.weight", plain["shared.weight"])
    result = model.load_state_dict(plain, strict=False, assign=True)
    missing = [key for key in result.missing_keys if key.rsplit(".", 1)[0] not in scaled]
    model.encoder.embed_tokens = model.shared
    if missing or result.unexpected_keys or any(p.is_meta for p in model.parameters()):
        raise ValueError("el codificador de texto no coincide con la configuración de umt5")
    return model.eval()


def _encode(model, tokenizer, text: str):
    import torch

    batch = tokenizer(
        [text], padding="max_length", max_length=MAX_TOKENS, truncation=True,
        add_special_tokens=True, return_attention_mask=True, return_tensors="pt",
    )
    length = int(batch.attention_mask.sum())
    with torch.inference_mode():
        hidden = model(batch.input_ids[:, :length], batch.attention_mask[:, :length]).last_hidden_state
    padded = torch.zeros(1, MAX_TOKENS, hidden.shape[-1], dtype=torch.bfloat16)
    padded[:, :length] = hidden
    return padded


def _encode_prompts(job: VideoJob, config_dir: str):
    from transformers import AutoTokenizer

    job.enter("text")
    params = job.params
    tokenizer = AutoTokenizer.from_pretrained(os.path.join(config_dir, "tokenizer"), local_files_only=True)
    encoder_path = params["text_encoder_path"]
    if os.path.normcase(os.path.dirname(encoder_path)) == os.path.normcase(os.path.join(config_dir, "text_encoder")):
        import torch
        from transformers import UMT5EncoderModel

        encoder = UMT5EncoderModel.from_pretrained(
            os.path.dirname(encoder_path), dtype=torch.bfloat16, low_cpu_mem_usage=True, local_files_only=True
        ).eval()
    else:
        encoder = _load_text_encoder(encoder_path, config_dir)
    job.check()
    positive = _encode(encoder, tokenizer, params["prompt"])
    job.check()
    return positive, _encode(encoder, tokenizer, params["negative_prompt"])


def _denoise(job: VideoJob, config_dir: str, positive, negative, seed: int):
    import torch
    from diffusers import UniPCMultistepScheduler, WanPipeline, WanTransformer3DModel

    job.enter("loading")
    params = job.params
    cuda = torch.cuda.is_available()
    device = "cuda" if cuda else "cpu"
    dtype = torch.float16 if cuda else torch.float32
    extra = {}
    if model_folder(params["transformer_path"]):
        from diffusers import GGUFQuantizationConfig

        dtype = torch.bfloat16
        extra["quantization_config"] = GGUFQuantizationConfig(compute_dtype=dtype)
    transformer = WanTransformer3DModel.from_single_file(
        params["transformer_path"], config=config_dir, subfolder="transformer", local_files_only=True, torch_dtype=dtype, **extra
    ).to(device)
    scheduler = UniPCMultistepScheduler.from_pretrained(
        config_dir, subfolder="scheduler", local_files_only=True, flow_shift=params["flow_shift"]
    )
    with open(os.path.join(config_dir, "model_index.json"), encoding="utf-8") as handle:
        expand = bool(json.load(handle).get("expand_timesteps"))
    pipe = WanPipeline(
        tokenizer=None, text_encoder=None, vae=None, scheduler=scheduler, transformer=transformer, expand_timesteps=expand
    )
    if expand:
        with open(os.path.join(config_dir, "vae", "config.json"), encoding="utf-8") as handle:
            vae_config = json.load(handle)
        pipe.vae_scale_factor_spatial = vae_config["scale_factor_spatial"]
        pipe.vae_scale_factor_temporal = vae_config["scale_factor_temporal"]
    pipe.set_progress_bar_config(disable=True)

    def on_step(_pipe, index, _timestep, kwargs):
        job.step = index + 1
        job.check()
        return kwargs

    job.enter("denoise")
    return pipe(
        prompt_embeds=positive.to(device, dtype), negative_prompt_embeds=negative.to(device, dtype),
        width=params["width"], height=params["height"], num_frames=params["frames"],
        num_inference_steps=params["steps"], guidance_scale=params["guidance_scale"],
        generator=torch.Generator("cpu").manual_seed(seed), output_type="latent", callback_on_step_end=on_step,
    ).frames


def _decode(job: VideoJob, config_dir: str, latents):
    import torch
    from diffusers import AutoencoderKLWan

    job.enter("vae")
    device = "cuda" if torch.cuda.is_available() else "cpu"
    vae_path = job.params["vae_path"]
    if model_folder(job.params["transformer_path"]):
        if os.path.basename(vae_path) != "diffusion_pytorch_model.safetensors":
            raise ValueError("el VAE elegido no es el de Wan 2.2")
        vae = AutoencoderKLWan.from_pretrained(os.path.dirname(vae_path), local_files_only=True, torch_dtype=torch.float32)
    else:
        vae = AutoencoderKLWan.from_single_file(
            vae_path, config=config_dir, subfolder="vae", local_files_only=True, torch_dtype=torch.float32
        )
    vae = vae.to(device)
    vae.enable_tiling()
    mean = torch.tensor(vae.config.latents_mean, device=device).view(1, -1, 1, 1, 1)
    std = torch.tensor(vae.config.latents_std, device=device).view(1, -1, 1, 1, 1)
    with torch.inference_mode():
        video = vae.decode(latents.to(device, vae.dtype) * std + mean, return_dict=False)[0]
    return ((video[0].permute(1, 2, 3, 0).clamp(-1, 1) + 1) * 127.5).round().to(torch.uint8).cpu().numpy()


def _write_mp4(job: VideoJob, ffmpeg: str, frames):
    job.enter("encoding")
    params = job.params
    target = params["output_path"]
    partial = f"{target}.part"
    os.makedirs(os.path.dirname(target), exist_ok=True)
    command = [
        ffmpeg, "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24",
        "-s", f"{params['width']}x{params['height']}", "-r", str(params["fps"]), "-i", "-",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "19", "-movflags", "+faststart", "-f", "mp4", partial,
    ]
    try:
        flags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
        subprocess.run(command, input=frames.tobytes(), check=True, capture_output=True, creationflags=flags, timeout=600)
        job.check()
        os.replace(partial, target)
    finally:
        if os.path.exists(partial):
            os.remove(partial)


def _add_audio(job: VideoJob, ffmpeg: str, seed: int) -> dict:
    job.stage = "audio"
    job.step = 0
    try:
        import audio_mmaudio

        audio_mmaudio.add_audio(job, ffmpeg, seed)
        return {"status": "ok"}
    except Cancelled:
        return {"status": "cancelled"}
    except Exception as err:
        out_of_memory = "torch" in sys.modules and isinstance(err, sys.modules["torch"].cuda.OutOfMemoryError)
        reason = "la GPU no tiene memoria suficiente" if out_of_memory else str(err)[:300]
        print(f"[sidecar] el sonido falló: {type(err).__name__}: {reason}", flush=True)
        return {"status": "error", "reason": reason}


def _generate(job: VideoJob, config_dir: str, ffmpeg: str) -> dict:
    import torch

    params = job.params
    seed = params["seed"] if params["seed"] >= 0 else int.from_bytes(os.urandom(4), "big") & 0x7FFFFFFF
    if torch.cuda.is_available():
        torch.cuda.reset_peak_memory_stats()
    config_dir = model_folder(params["transformer_path"]) or config_dir
    positive, negative = _encode_prompts(job, config_dir)
    _free()
    latents = _denoise(job, config_dir, positive, negative, seed)
    _free()
    frames = _decode(job, config_dir, latents)
    _free()
    _write_mp4(job, ffmpeg, frames)
    del frames
    vram_peak = int(torch.cuda.max_memory_allocated()) if torch.cuda.is_available() else None
    audio = None
    if params.get("audio"):
        _free()
        audio = _add_audio(job, ffmpeg, seed)
    return {
        "audio": audio,
        "output_path": params["output_path"],
        "seed": seed,
        "steps": params["steps"],
        "video": {"width": params["width"], "height": params["height"], "frames": params["frames"], "fps": params["fps"]},
        "model": os.path.basename(params["transformer_path"]),
        "vram_peak_bytes": vram_peak,
    }


def run(job: VideoJob, config_dir: str, ffmpeg: str):
    status = "error"
    try:
        job.result = _generate(job, config_dir, ffmpeg)
        status = "done"
    except Cancelled:
        status = "cancelled"
    except Exception as err:
        out_of_memory = "torch" in sys.modules and isinstance(err, sys.modules["torch"].cuda.OutOfMemoryError)
        job.error = "la GPU no tiene memoria suficiente para generar el video" if out_of_memory else str(err)[:500]
        print(f"[sidecar] el video falló: {type(err).__name__}: {job.error}", flush=True)
    finally:
        _free()
        job.finished = time.perf_counter()
        job.status = status
