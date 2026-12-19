import os
import subprocess
import sys

VENDOR_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "vendor")
CLIP_SIZE = 384
CLIP_FPS = 8.0
SYNC_SIZE = 224
SYNC_FPS = 25.0


def _video_features(path: str, duration: float):
    import torch
    from mmaudio.data.av_utils import read_frames
    from torchvision.transforms import v2

    frames, _, _ = read_frames(path, [CLIP_FPS, SYNC_FPS], 0, duration, False)
    clip, sync = (torch.from_numpy(chunk).permute(0, 3, 1, 2) for chunk in frames)
    clip_transform = v2.Compose([
        v2.Resize((CLIP_SIZE, CLIP_SIZE), interpolation=v2.InterpolationMode.BICUBIC),
        v2.ToImage(),
        v2.ToDtype(torch.float32, scale=True),
    ])
    sync_transform = v2.Compose([
        v2.Resize(SYNC_SIZE, interpolation=v2.InterpolationMode.BICUBIC),
        v2.CenterCrop(SYNC_SIZE),
        v2.ToImage(),
        v2.ToDtype(torch.float32, scale=True),
        v2.Normalize(mean=[0.5, 0.5, 0.5], std=[0.5, 0.5, 0.5]),
    ])
    clip = clip_transform(clip)
    sync = sync_transform(sync)
    duration = min(duration, clip.shape[0] / CLIP_FPS, sync.shape[0] / SYNC_FPS)
    return clip[:int(CLIP_FPS * duration)].unsqueeze(0), sync[:int(SYNC_FPS * duration)].unsqueeze(0), duration


def _synthesize(job, video_path: str, duration: float, prompt: str, settings: dict, seed: int):
    if VENDOR_DIR not in sys.path:
        sys.path.insert(0, VENDOR_DIR)
    import torch
    from mmaudio.model.flow_matching import FlowMatching
    from mmaudio.model.networks import get_my_mmaudio
    from mmaudio.model.sequence_config import CONFIG_44K
    from mmaudio.model.utils.features_utils import FeaturesUtils

    device = "cuda" if torch.cuda.is_available() else "cpu"
    dtype = torch.bfloat16 if device == "cuda" else torch.float32
    clip, sync, duration = _video_features(video_path, duration)
    job.check()

    with torch.inference_mode():
        net = get_my_mmaudio("large_44k_v2").to(device, dtype).eval()
        net.load_weights(torch.load(settings["model_path"], map_location=device, weights_only=True))
        features = FeaturesUtils(
            tod_vae_ckpt=settings["vae_path"], synchformer_ckpt=settings["synchformer_path"],
            enable_conditions=True, mode="44k", need_vae_encoder=False,
            clip_dir=settings["clip_dir"], vocoder_dir=settings["vocoder_dir"],
        ).to(device, dtype).eval()
        job.check()

        sequence = CONFIG_44K
        original = sequence.duration
        sequence.duration = duration
        try:
            net.update_seq_lengths(sequence.latent_seq_len, sequence.clip_seq_len, sequence.sync_seq_len)
            clip_features = features.encode_video_with_clip(clip.to(device, dtype), batch_size=40)
            sync_features = features.encode_video_with_sync(sync.to(device, dtype), batch_size=40)
            conditions = net.preprocess_conditions(clip_features, sync_features, features.encode_text([prompt]))
            empty = net.get_empty_conditions(
                1, negative_text_features=features.encode_text([settings["negative_prompt"]]))
            rng = torch.Generator(device=device).manual_seed(seed)
            noise = torch.randn(1, net.latent_seq_len, net.latent_dim, device=device, dtype=dtype, generator=rng)
            flow = FlowMatching(min_sigma=0, inference_mode="euler", num_steps=settings["steps"])

            def velocity(t, x):
                job.check()
                return net.ode_wrapper(t, x, conditions, empty, settings["cfg_strength"])

            latent = net.unnormalize(flow.to_data(velocity, noise))
            audio = features.vocode(features.decode(latent))
            return audio.float().cpu()[0, 0].numpy(), sequence.sampling_rate
        finally:
            sequence.duration = original


def add_audio(job, ffmpeg: str, seed: int):
    params = job.params
    settings = params["audio"]
    target = params["output_path"]
    duration = params["frames"] / params["fps"]
    audio_seed = settings["seed"] if settings["seed"] >= 0 else seed
    samples, rate = _synthesize(job, target, duration, params["prompt"], settings, audio_seed)
    job.check()

    partial = f"{target}.part"
    command = [
        ffmpeg, "-y", "-loglevel", "error", "-i", target,
        "-f", "f32le", "-ar", str(rate), "-ac", "1", "-i", "-",
        "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
        "-movflags", "+faststart", "-f", "mp4", partial,
    ]
    try:
        flags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
        subprocess.run(command, input=samples.tobytes(), check=True, capture_output=True,
                       creationflags=flags, timeout=600)
        job.check()
        os.replace(partial, target)
    finally:
        if os.path.exists(partial):
            os.remove(partial)
