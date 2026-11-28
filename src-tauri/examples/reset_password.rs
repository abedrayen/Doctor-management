//! Local recovery: reset the practice doctor password without wiping clinical data.
//!
//! Usage (from repo root, app closed):
//!   $env:CARGO_TARGET_DIR = "C:\cargo-target-cabinet"
//!   cargo run --example reset_password --manifest-path src-tauri/Cargo.toml -- "NouveauMotDePasse"

use cabinet_pediatrique_lib::application::auth as app_auth;
use cabinet_pediatrique_lib::database::connection;
use cabinet_pediatrique_lib::domain::error::AppResult;
use cabinet_pediatrique_lib::infrastructure::{db, paths::AppPaths};
use cabinet_pediatrique_lib::security::auth;

fn main() {
    if let Err(err) = run() {
        eprintln!("Échec : {err}");
        std::process::exit(1);
    }
}

fn run() -> AppResult<()> {
    let new_password = std::env::args()
        .nth(1)
        .unwrap_or_else(|| "Demo2026!".to_string());

    auth::validate_password(&new_password)?;

    let paths = AppPaths::new()?;
    let key = db::load_or_create_key(&paths)?;
    let conn = connection::open(&paths.db_file(), &key)?;

    if app_auth::is_setup_required(&conn)? {
        eprintln!("Aucun médecin configuré — lancez l'application pour le premier setup.");
        return Ok(());
    }

    let doctor = app_auth::primary_doctor(&conn)?;
    let hash = auth::hash_password(&new_password)?;
    conn.execute(
        "UPDATE doctors SET password_hash = ?1, updated_at = datetime('now') WHERE id = ?2",
        rusqlite::params![hash, doctor.id],
    )?;

    println!("Mot de passe réinitialisé pour « {} ».", doctor.display_name);
    println!("Nouveau mot de passe : {new_password}");
    Ok(())
}
