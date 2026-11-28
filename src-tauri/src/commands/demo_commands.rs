//! Development-only demo seeding.

use tauri::State;

use crate::AppState;
use crate::application::demo_seed::{self, DemoSeedResult};
use crate::commands::secured;
use crate::domain::error::AppError;

/// Inserts fictional patients / growth / consultations for local UX testing.
/// Idempotent. Available in debug builds only.
#[tauri::command]
pub async fn seed_demo_data(state: State<'_, AppState>) -> Result<DemoSeedResult, String> {
    if !cfg!(debug_assertions) {
        return Err(AppError::validation(
            "Le chargement des données de démonstration n'est disponible qu'en développement.",
        )
        .into());
    }
    secured(&state, |c| demo_seed::seed(c.conn))
}
