use crate::cache::write_bytes_atomic;
use crate::models::AudioTrimResult;
use crate::path_util::normalize_windows_path;
use crate::{CoreError, CoreResult};
use std::fs::File;
use std::io::ErrorKind;
use std::path::Path;
use symphonia::core::audio::SampleBuffer;
use symphonia::core::codecs::{DecoderOptions, CODEC_TYPE_NULL};
use symphonia::core::errors::Error as SymphoniaError;
use symphonia::core::formats::FormatOptions;
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;

pub const WAVEFORM_BARS: usize = 96;
const UNKNOWN_LEN_BLOCK_FRAMES: usize = 4096;
const BPM_MIN_DURATION_MS: i64 = 15_000;
const BPM_HOP_MS: f64 = 20.0;
const MAX_BPM_ENV_FRAMES: usize = 4_500; // cap analysis window at 90s for bounded memory

#[derive(Debug, Clone)]
pub struct AudioAnalysis {
    pub duration_ms: i64,
    pub sample_rate: i64,
    pub channels: i64,
    pub waveform_peaks: Vec<u8>,
    pub bpm: Option<f64>,
}

/// Decodes an audio file via streaming `symphonia` to extract technical metadata,
/// a 96-bar normalized peak waveform (`0..255`), and an onset-autocorrelation BPM estimate (`>= 15 s`).
pub fn analyze_audio_file(path: &Path) -> CoreResult<AudioAnalysis> {
    let file = File::open(path)?;
    let mss = MediaSourceStream::new(Box::new(file), Default::default());

    let mut hint = Hint::new();
    if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
        hint.with_extension(ext);
    }

    let probed = symphonia::default::get_probe()
        .format(
            &hint,
            mss,
            &FormatOptions::default(),
            &MetadataOptions::default(),
        )
        .map_err(|e| CoreError::Audio(format!("probe failed: {e}")))?;

    let mut format = probed.format;
    let track = format
        .default_track()
        .or_else(|| {
            format
                .tracks()
                .iter()
                .find(|t| t.codec_params.codec != CODEC_TYPE_NULL)
        })
        .ok_or_else(|| CoreError::Audio("no supported audio track found".to_string()))?;

    let track_id = track.id;
    let codec_params = track.codec_params.clone();
    let known_frames = codec_params.n_frames.filter(|&n| n > 0);
    let mut sample_rate = codec_params.sample_rate.unwrap_or(0) as i64;
    let mut channels = codec_params
        .channels
        .map(|c| c.count() as i64)
        .unwrap_or(0);

    let mut decoder = symphonia::default::get_codecs()
        .make(&codec_params, &DecoderOptions::default())
        .map_err(|e| CoreError::Audio(format!("decoder init failed: {e}")))?;

    let mut fixed_buckets = [0.0f32; WAVEFORM_BARS];
    let mut dynamic_blocks: Vec<f32> = Vec::new();
    let mut current_block_peak = 0.0f32;
    let mut current_block_frames = 0usize;
    let mut total_frames: u64 = 0;

    let mut energy_env: Vec<f32> = Vec::new();
    let mut env_acc = 0.0f32;
    let mut env_count = 0usize;
    let mut hop_frames = 0usize;

    loop {
        let packet = match format.next_packet() {
            Ok(pkt) => pkt,
            Err(SymphoniaError::IoError(err)) if err.kind() == ErrorKind::UnexpectedEof => break,
            Err(SymphoniaError::ResetRequired) => {
                decoder.reset();
                continue;
            }
            Err(err) => return Err(CoreError::Audio(format!("packet read failed: {err}"))),
        };

        if packet.track_id() != track_id {
            continue;
        }

        let decoded = match decoder.decode(&packet) {
            Ok(buf) => buf,
            Err(SymphoniaError::DecodeError(_)) => continue,
            Err(SymphoniaError::IoError(err)) if err.kind() == ErrorKind::UnexpectedEof => break,
            Err(err) => return Err(CoreError::Audio(format!("decode failed: {err}"))),
        };

        let spec = *decoded.spec();
        let ch_count = spec.channels.count().max(1);
        if sample_rate == 0 {
            sample_rate = spec.rate as i64;
        }
        if channels == 0 {
            channels = ch_count as i64;
        }
        if hop_frames == 0 && sample_rate > 0 {
            hop_frames = ((sample_rate as f64 * (BPM_HOP_MS / 1000.0)).round() as usize).max(128);
        }

        let mut sample_buf = SampleBuffer::<f32>::new(decoded.capacity() as u64, spec);
        sample_buf.copy_interleaved_ref(decoded);
        let samples = sample_buf.samples();

        for frame in samples.chunks(ch_count) {
            let mut frame_peak = 0.0f32;
            let mut mono_sq = 0.0f32;
            for &s in frame {
                let a = s.abs();
                if a > frame_peak {
                    frame_peak = a;
                }
                mono_sq += s * s;
            }

            if hop_frames > 0 && energy_env.len() < MAX_BPM_ENV_FRAMES {
                env_acc += mono_sq / ch_count as f32;
                env_count += 1;
                if env_count >= hop_frames {
                    energy_env.push((env_acc / env_count as f32).sqrt());
                    env_acc = 0.0;
                    env_count = 0;
                }
            }

            if let Some(expected) = known_frames {
                let idx = ((total_frames as u128 * WAVEFORM_BARS as u128) / expected as u128)
                    .min((WAVEFORM_BARS - 1) as u128) as usize;
                if frame_peak > fixed_buckets[idx] {
                    fixed_buckets[idx] = frame_peak;
                }
            } else {
                if frame_peak > current_block_peak {
                    current_block_peak = frame_peak;
                }
                current_block_frames += 1;
                if current_block_frames >= UNKNOWN_LEN_BLOCK_FRAMES {
                    dynamic_blocks.push(current_block_peak);
                    current_block_peak = 0.0;
                    current_block_frames = 0;
                }
            }
            total_frames += 1;
        }
    }

    if known_frames.is_none() && current_block_frames > 0 {
        dynamic_blocks.push(current_block_peak);
    }

    let raw_bars = if known_frames.is_some() {
        fixed_buckets
    } else {
        downsample_blocks_to_bars(&dynamic_blocks)
    };

    let waveform_peaks = normalize_bars(&raw_bars);
    let effective_frames = if total_frames > 0 {
        total_frames
    } else {
        known_frames.unwrap_or(0)
    };
    let duration_ms = if sample_rate > 0 {
        ((effective_frames as u128 * 1000) / sample_rate as u128) as i64
    } else {
        0
    };

    let bpm = if duration_ms >= BPM_MIN_DURATION_MS && hop_frames > 0 && sample_rate > 0 {
        let hop_secs = hop_frames as f64 / sample_rate as f64;
        estimate_bpm_from_envelope(&energy_env, hop_secs)
    } else {
        None
    };

    Ok(AudioAnalysis {
        duration_ms,
        sample_rate,
        channels,
        waveform_peaks,
        bpm,
    })
}

/// Estimates tempo (`60..=180 BPM`) from a short-time RMS energy envelope using half-wave
/// onset flux and normalized autocorrelation with octave weighting toward `85..160 BPM`.
pub fn estimate_bpm_from_envelope(energy_env: &[f32], hop_secs: f64) -> Option<f64> {
    if energy_env.len() < 120 || hop_secs <= 0.0 {
        return None;
    }

    let mut onset = Vec::with_capacity(energy_env.len());
    onset.push(0.0f32);
    for i in 1..energy_env.len() {
        let diff = (energy_env[i] - energy_env[i - 1]).max(0.0);
        onset.push(diff);
    }

    // Remove local DC mean to isolate periodic transients.
    let mean: f32 = onset.iter().sum::<f32>() / onset.len() as f32;
    let mut centered: Vec<f32> = onset.iter().map(|&v| (v - mean).max(0.0)).collect();
    let energy: f32 = centered.iter().map(|&v| v * v).sum();
    if energy <= 1e-6 {
        return None;
    }
    let norm = energy.sqrt();
    for v in &mut centered {
        *v /= norm;
    }

    let min_lag = ((60.0 / 180.0) / hop_secs).floor().max(2.0) as usize;
    let max_lag = (((60.0 / 60.0) / hop_secs).ceil() as usize).min(centered.len() / 2);
    if min_lag >= max_lag {
        return None;
    }

    let mut best_score = 0.0f64;
    let mut best_lag = 0usize;
    let mut best_raw_corr = 0.0f64;

    for lag in min_lag..=max_lag {
        let count = centered.len() - lag;
        let mut dot = 0.0f64;
        for i in 0..count {
            dot += (centered[i] as f64) * (centered[i + lag] as f64);
        }
        let corr = dot / (count as f64 / centered.len() as f64).max(0.25);
        let bpm = 60.0 / (lag as f64 * hop_secs);
        // Mild octave preference toward natural music tempos (85..160 BPM).
        let prior = if (85.0..=160.0).contains(&bpm) {
            1.0
        } else {
            0.88
        };
        let score = corr * prior;
        if score > best_score {
            best_score = score;
            best_lag = lag;
            best_raw_corr = corr;
        }
    }

    if best_lag == 0 || best_raw_corr < 0.08 {
        return None;
    }

    let bpm = (60.0 / (best_lag as f64 * hop_secs)).clamp(60.0, 180.0);
    Some((bpm * 10.0).round() / 10.0)
}

/// Decodes `[start_ms, end_ms]` from any symphonia-supported audio asset and writes a clean
/// 16-bit PCM WAV file into `<cache_root>/trims/` ready for native drag-out or clipboard copy.
pub fn export_audio_trim(
    src_path: &Path,
    cache_root: &Path,
    asset_id: i64,
    start_ms: u64,
    end_ms: u64,
) -> CoreResult<AudioTrimResult> {
    if end_ms <= start_ms || (end_ms - start_ms) < 50 {
        return Err(CoreError::InvalidInput(
            "durasi potongan minimal 50 ms".to_string(),
        ));
    }

    let file = File::open(src_path)?;
    let mss = MediaSourceStream::new(Box::new(file), Default::default());

    let mut hint = Hint::new();
    if let Some(ext) = src_path.extension().and_then(|e| e.to_str()) {
        hint.with_extension(ext);
    }

    let probed = symphonia::default::get_probe()
        .format(
            &hint,
            mss,
            &FormatOptions::default(),
            &MetadataOptions::default(),
        )
        .map_err(|e| CoreError::Audio(format!("probe failed: {e}")))?;

    let mut format = probed.format;
    let track = format
        .default_track()
        .or_else(|| {
            format
                .tracks()
                .iter()
                .find(|t| t.codec_params.codec != CODEC_TYPE_NULL)
        })
        .ok_or_else(|| CoreError::Audio("no supported audio track found".to_string()))?;

    let track_id = track.id;
    let codec_params = track.codec_params.clone();
    let mut sample_rate = codec_params.sample_rate.unwrap_or(0);
    let mut channels = codec_params.channels.map(|c| c.count()).unwrap_or(0);

    let mut decoder = symphonia::default::get_codecs()
        .make(&codec_params, &DecoderOptions::default())
        .map_err(|e| CoreError::Audio(format!("decoder init failed: {e}")))?;

    let mut pcm_bytes: Vec<u8> = Vec::new();
    let mut frame_cursor: u64 = 0;
    let mut start_frame: u64 = 0;
    let mut end_frame: u64 = 0;
    let mut bounds_ready = false;

    loop {
        let packet = match format.next_packet() {
            Ok(pkt) => pkt,
            Err(SymphoniaError::IoError(err)) if err.kind() == ErrorKind::UnexpectedEof => break,
            Err(SymphoniaError::ResetRequired) => {
                decoder.reset();
                continue;
            }
            Err(err) => return Err(CoreError::Audio(format!("packet read failed: {err}"))),
        };

        if packet.track_id() != track_id {
            continue;
        }

        let decoded = match decoder.decode(&packet) {
            Ok(buf) => buf,
            Err(SymphoniaError::DecodeError(_)) => continue,
            Err(SymphoniaError::IoError(err)) if err.kind() == ErrorKind::UnexpectedEof => break,
            Err(err) => return Err(CoreError::Audio(format!("decode failed: {err}"))),
        };

        let spec = *decoded.spec();
        if sample_rate == 0 {
            sample_rate = spec.rate;
        }
        if channels == 0 {
            channels = spec.channels.count().max(1);
        }
        if !bounds_ready && sample_rate > 0 {
            start_frame = (start_ms as u128 * sample_rate as u128 / 1000) as u64;
            end_frame = (end_ms as u128 * sample_rate as u128 / 1000) as u64;
            bounds_ready = true;
        }

        let ch_count = spec.channels.count().max(1);
        let mut sample_buf = SampleBuffer::<f32>::new(decoded.capacity() as u64, spec);
        sample_buf.copy_interleaved_ref(decoded);
        let samples = sample_buf.samples();
        let pkt_frames = (samples.len() / ch_count) as u64;

        if bounds_ready && frame_cursor + pkt_frames > start_frame && frame_cursor < end_frame {
            let local_start = start_frame.saturating_sub(frame_cursor) as usize;
            let local_end = (end_frame - frame_cursor).min(pkt_frames) as usize;
            for frame_idx in local_start..local_end {
                let base = frame_idx * ch_count;
                for c in 0..channels.min(ch_count) {
                    let s = samples[base + c].clamp(-1.0, 1.0);
                    let pcm = (s * i16::MAX as f32).round() as i16;
                    pcm_bytes.extend_from_slice(&pcm.to_le_bytes());
                }
            }
        }

        frame_cursor += pkt_frames;
        if bounds_ready && frame_cursor >= end_frame {
            break;
        }
    }

    if pcm_bytes.is_empty() || sample_rate == 0 || channels == 0 {
        return Err(CoreError::Audio(
            "rentang potongan berada di luar panjang audio".to_string(),
        ));
    }

    let wav_bytes = wrap_pcm16_wav(&pcm_bytes, sample_rate, channels as u16);
    let stem_clean: String = src_path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("clip")
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '-' { c } else { '_' })
        .take(36)
        .collect();
    let hash8 = &blake3::hash(&wav_bytes).to_hex()[..8];
    let filename = format!("{stem_clean}_trim_{asset_id}_{start_ms}-{end_ms}_{hash8}.wav");
    let out_path = cache_root.join("trims").join(filename);
    write_bytes_atomic(&out_path, &wav_bytes)?;

    let written_frames = pcm_bytes.len() as u64 / (channels as u64 * 2);
    let actual_duration_ms = ((written_frames as u128 * 1000) / sample_rate as u128) as i64;

    Ok(AudioTrimResult {
        path: normalize_windows_path(&out_path),
        duration_ms: actual_duration_ms,
        sample_rate: sample_rate as i64,
        channels: channels as i64,
        size_bytes: wav_bytes.len() as u64,
    })
}

fn wrap_pcm16_wav(pcm_data: &[u8], sample_rate: u32, channels: u16) -> Vec<u8> {
    let data_bytes = pcm_data.len() as u32;
    let riff_size = 36u32.saturating_add(data_bytes);
    let block_align = channels * 2;
    let byte_rate = sample_rate * block_align as u32;

    let mut out = Vec::with_capacity(44 + pcm_data.len());
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&riff_size.to_le_bytes());
    out.extend_from_slice(b"WAVE");
    out.extend_from_slice(b"fmt ");
    out.extend_from_slice(&16u32.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&channels.to_le_bytes());
    out.extend_from_slice(&sample_rate.to_le_bytes());
    out.extend_from_slice(&byte_rate.to_le_bytes());
    out.extend_from_slice(&block_align.to_le_bytes());
    out.extend_from_slice(&16u16.to_le_bytes());
    out.extend_from_slice(b"data");
    out.extend_from_slice(&data_bytes.to_le_bytes());
    out.extend_from_slice(pcm_data);
    out
}

fn downsample_blocks_to_bars(blocks: &[f32]) -> [f32; WAVEFORM_BARS] {
    let mut out = [0.0f32; WAVEFORM_BARS];
    if blocks.is_empty() {
        return out;
    }
    for (bar_idx, slot) in out.iter_mut().enumerate() {
        let start = (bar_idx * blocks.len()) / WAVEFORM_BARS;
        let end = (((bar_idx + 1) * blocks.len()) / WAVEFORM_BARS)
            .max(start + 1)
            .min(blocks.len());
        let mut peak = 0.0f32;
        for &v in &blocks[start..end] {
            if v > peak {
                peak = v;
            }
        }
        *slot = peak;
    }
    out
}

fn normalize_bars(bars: &[f32; WAVEFORM_BARS]) -> Vec<u8> {
    let max_peak = bars
        .iter()
        .copied()
        .fold(0.0f32, |acc, v| if v > acc { v } else { acc });

    if max_peak <= 1e-6 {
        return vec![0u8; WAVEFORM_BARS];
    }

    bars.iter()
        .map(|&v| {
            let norm = (v / max_peak).clamp(0.0, 1.0).powf(0.85);
            (norm * 255.0).round().clamp(0.0, 255.0) as u8
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use tempfile::TempDir;

    fn write_synthetic_wav(path: &Path, sample_rate: u32, duration_secs: f32) {
        let num_samples = (sample_rate as f32 * duration_secs) as usize;
        let data_bytes = (num_samples * 2) as u32;
        let riff_size = 36 + data_bytes;

        let mut f = File::create(path).unwrap();
        f.write_all(b"RIFF").unwrap();
        f.write_all(&riff_size.to_le_bytes()).unwrap();
        f.write_all(b"WAVE").unwrap();
        f.write_all(b"fmt ").unwrap();
        f.write_all(&16u32.to_le_bytes()).unwrap();
        f.write_all(&1u16.to_le_bytes()).unwrap();
        f.write_all(&1u16.to_le_bytes()).unwrap();
        f.write_all(&sample_rate.to_le_bytes()).unwrap();
        f.write_all(&(sample_rate * 2).to_le_bytes()).unwrap();
        f.write_all(&2u16.to_le_bytes()).unwrap();
        f.write_all(&16u16.to_le_bytes()).unwrap();
        f.write_all(b"data").unwrap();
        f.write_all(&data_bytes.to_le_bytes()).unwrap();

        for i in 0..num_samples {
            let env = (i as f32 / num_samples as f32).clamp(0.1, 1.0);
            let t = i as f32 / sample_rate as f32;
            let sample = (2.0 * std::f32::consts::PI * 440.0 * t).sin() * env;
            let pcm = (sample * i16::MAX as f32) as i16;
            f.write_all(&pcm.to_le_bytes()).unwrap();
        }
    }

    #[test]
    fn extracts_96_bar_waveform_and_exports_clean_wav_trim() {
        let dir = TempDir::new().unwrap();
        let wav_path = dir.path().join("whoosh.wav");
        write_synthetic_wav(&wav_path, 48_000, 2.0);

        let info = analyze_audio_file(&wav_path).unwrap();
        assert_eq!(info.sample_rate, 48_000);
        assert_eq!(info.channels, 1);
        assert!((info.duration_ms - 2000).abs() <= 5);
        assert_eq!(info.waveform_peaks.len(), WAVEFORM_BARS);
        assert!(info.bpm.is_none()); // under 15s SFX

        let trim = export_audio_trim(&wav_path, dir.path(), 7, 500, 1250).unwrap();
        assert!((trim.duration_ms - 750).abs() <= 10);
        assert_eq!(trim.sample_rate, 48_000);
        assert!(Path::new(&trim.path).is_file());

        // Re-analyze exported WAV to verify valid RIFF/WAVE PCM16 output.
        let recheck = analyze_audio_file(Path::new(&trim.path)).unwrap();
        assert!((recheck.duration_ms - 750).abs() <= 10);
    }

    #[test]
    fn estimates_120_bpm_from_periodic_kick_envelope() {
        let hop_secs = 0.02;
        let frames = 900; // 18s at 20ms hop
        let mut env = vec![0.05f32; frames];
        // Beat every 0.50s (25 hops) = 120 BPM.
        for i in (0..frames).step_by(25) {
            env[i] = 1.0;
            if i + 1 < frames {
                env[i + 1] = 0.6;
            }
            if i + 2 < frames {
                env[i + 2] = 0.25;
            }
        }
        let bpm = estimate_bpm_from_envelope(&env, hop_secs).expect("expected detected BPM");
        assert!((bpm - 120.0).abs() <= 2.0, "expected ~120 BPM, got {bpm}");
    }

    #[test]
    fn handles_corrupt_audio_file_without_panic() {
        let dir = TempDir::new().unwrap();
        let bad_path = dir.path().join("broken.mp3");
        std::fs::write(&bad_path, b"not an audio stream at all").unwrap();
        assert!(analyze_audio_file(&bad_path).is_err());
    }
}
