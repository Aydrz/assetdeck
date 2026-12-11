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

#[derive(Debug, Clone)]
pub struct AudioAnalysis {
    pub duration_ms: i64,
    pub sample_rate: i64,
    pub channels: i64,
    pub waveform_peaks: Vec<u8>,
}

/// Decodes an audio file via streaming `symphonia` to extract technical metadata
/// and a 96-bar normalized peak waveform (`0..255`) using constant/bounded memory.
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

        let mut sample_buf = SampleBuffer::<f32>::new(decoded.capacity() as u64, spec);
        sample_buf.copy_interleaved_ref(decoded);
        let samples = sample_buf.samples();

        for frame in samples.chunks(ch_count) {
            let mut frame_peak = 0.0f32;
            for &s in frame {
                let a = s.abs();
                if a > frame_peak {
                    frame_peak = a;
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

    Ok(AudioAnalysis {
        duration_ms,
        sample_rate,
        channels,
        waveform_peaks,
    })
}

fn downsample_blocks_to_bars(blocks: &[f32]) -> [f32; WAVEFORM_BARS] {
    let mut out = [0.0f32; WAVEFORM_BARS];
    if blocks.is_empty() {
        return out;
    }
    for (bar_idx, slot) in out.iter_mut().enumerate() {
        let start = (bar_idx * blocks.len()) / WAVEFORM_BARS;
        let end = (((bar_idx + 1) * blocks.len()) / WAVEFORM_BARS).max(start + 1).min(blocks.len());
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
            // Ramp envelope so second half is louder than first half
            let env = (i as f32 / num_samples as f32).clamp(0.1, 1.0);
            let t = i as f32 / sample_rate as f32;
            let sample = (2.0 * std::f32::consts::PI * 440.0 * t).sin() * env;
            let pcm = (sample * i16::MAX as f32) as i16;
            f.write_all(&pcm.to_le_bytes()).unwrap();
        }
    }

    #[test]
    fn extracts_96_bar_waveform_and_metadata_from_synthetic_wav() {
        let dir = TempDir::new().unwrap();
        let wav_path = dir.path().join("whoosh.wav");
        write_synthetic_wav(&wav_path, 48_000, 1.0);

        let info = analyze_audio_file(&wav_path).unwrap();
        assert_eq!(info.sample_rate, 48_000);
        assert_eq!(info.channels, 1);
        assert!((info.duration_ms - 1000).abs() <= 5);
        assert_eq!(info.waveform_peaks.len(), WAVEFORM_BARS);
        assert!(info.waveform_peaks[90] > info.waveform_peaks[5]);
        assert_eq!(*info.waveform_peaks.iter().max().unwrap(), 255);
    }

    #[test]
    fn handles_corrupt_audio_file_without_panic() {
        let dir = TempDir::new().unwrap();
        let bad_path = dir.path().join("broken.mp3");
        std::fs::write(&bad_path, b"not an audio stream at all").unwrap();
        assert!(analyze_audio_file(&bad_path).is_err());
    }
}
