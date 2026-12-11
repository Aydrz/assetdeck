pub mod audio;
pub mod cache;
pub mod color;
pub mod db;
pub mod duplicates;
pub mod font;
pub mod lut;
pub mod models;
pub mod organizer;
pub mod path_util;
pub mod queue;
pub mod raw_psd;
pub mod scanner;
pub mod search;
pub mod settings;
pub mod thumb;
pub mod video;
pub mod watcher;
pub mod xmp;

use thiserror::Error;

#[derive(Debug, Error)]
pub enum CoreError {
    #[error("IO error: {0}")]
    Io(#[from] std::io::Error),
    #[error("SQLite error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("Database pool error: {0}")]
    Pool(#[from] r2d2::Error),
    #[error("JSON serialization error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("Image processing error: {0}")]
    Image(String),
    #[error("Audio decoding error: {0}")]
    Audio(String),
    #[error("Invalid input: {0}")]
    InvalidInput(String),
    #[error("Not found: {0}")]
    NotFound(String),
}

pub type CoreResult<T> = Result<T, CoreError>;
