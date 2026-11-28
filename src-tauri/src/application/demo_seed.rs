//! Local development mock data (patients, growth, consultations, RDV, vaccinations).
//! Idempotent: skips when a `[DEMO]` patient note already exists.

use chrono::{Duration, Local, Months, NaiveDate};
use rusqlite::Connection;
use serde::Serialize;
use serde_json::json;

use crate::application::{appointments, audit, consultations, growth, patients, vaccinations};
use crate::database::count;
use crate::domain::error::AppResult;
use crate::domain::models::*;

const DEMO_MARKER: &str = "[DEMO]";

#[derive(Debug, Serialize)]
pub struct DemoSeedResult {
    pub already_seeded: bool,
    pub patients_created: usize,
    pub measurements_created: usize,
    pub consultations_created: usize,
    pub appointments_created: usize,
    pub vaccinations_created: usize,
    pub patient_names: Vec<String>,
}

struct MeasurementSpec {
    age_months: u32,
    weight_kg: f64,
    height_cm: f64,
    head_cm: Option<f64>,
}

fn today() -> NaiveDate {
    Local::now().date_naive()
}

fn months_ago(months: u32) -> NaiveDate {
    today() - Months::new(months)
}

fn date_at_age(birth: NaiveDate, age_months: u32) -> NaiveDate {
    birth + Months::new(age_months)
}

fn iso_date(d: NaiveDate) -> String {
    d.format("%Y-%m-%d").to_string()
}

fn iso_datetime(d: NaiveDate, hour: u32, minute: u32) -> String {
    format!(
        "{}T{:02}:{:02}:00",
        d.format("%Y-%m-%d"),
        hour.min(23),
        minute.min(59)
    )
}

fn already_seeded(conn: &Connection) -> AppResult<bool> {
    let n = count(
        conn,
        "SELECT COUNT(*) FROM patient_notes WHERE body LIKE ?1",
        [format!("%{DEMO_MARKER}%")],
    )?;
    Ok(n > 0)
}

fn create_patient(
    conn: &Connection,
    nom: &str,
    prenom: &str,
    birth: NaiveDate,
    sexe: &str,
    note: &str,
) -> AppResult<String> {
    let detail = patients::create(
        conn,
        PatientForm {
            patient: PatientData {
                nom: nom.into(),
                prenom: prenom.into(),
                date_naissance: iso_date(birth),
                sexe: sexe.into(),
                photo_path: None,
                adresse: Some("12 avenue Habib Bourguiba".into()),
                gouvernorat: Some("Tunis".into()),
                delegation: Some("Bab Bhar".into()),
            },
            contact: ContactData {
                nom_pere: Some("Ben Ali".into()),
                prenom_pere: Some("Karim".into()),
                nom_mere: Some(nom.into()),
                prenom_mere: Some("Amira".into()),
                telephone_principal: Some("+21620123456".into()),
                telephone_secondaire: Some("+21698111222".into()),
                email: Some("demo.parent@example.tn".into()),
                contact_urgence: Some("Grand-mère · +21622555444".into()),
            },
            history: HistoryData {
                terme_naissance: Some("À terme".into()),
                prematurite: Some(false),
                poids_naissance_kg: Some(3.3),
                taille_naissance_cm: Some(50.0),
                perimetre_cranien_naissance_cm: Some(34.5),
                apgar_1: Some(9),
                apgar_5: Some(10),
                type_accouchement: Some("Voie basse".into()),
                infos_naissance: Some("Données fictives de démonstration.".into()),
                allergies_connues: None,
                antecedents_medicaux: None,
                antecedents_chirurgicaux: None,
                antecedents_familiaux: None,
                maladies_chroniques: None,
                traitements_en_cours: None,
                autres_observations: None,
            },
            notes: vec![NoteData {
                body: format!("{DEMO_MARKER} {note}"),
            }],
        },
    )?;
    Ok(detail.patient.record.id)
}

fn add_measurements(
    conn: &Connection,
    patient_id: &str,
    birth: NaiveDate,
    specs: &[MeasurementSpec],
) -> AppResult<usize> {
    let mut n = 0;
    for spec in specs {
        let measured = date_at_age(birth, spec.age_months);
        if measured > today() {
            continue;
        }
        growth::add(
            conn,
            GrowthData {
                patient_id: patient_id.into(),
                measured_at: iso_date(measured),
                poids_kg: Some(spec.weight_kg),
                taille_cm: Some(spec.height_cm),
                perimetre_cranien_cm: spec.head_cm,
                notes: Some("Mesure de démonstration".into()),
            },
        )?;
        n += 1;
    }
    Ok(n)
}

fn finalize_visit(
    conn: &Connection,
    patient_id: &str,
    consulted_at: &str,
    motif: &str,
    weight: f64,
    height: f64,
    head: Option<f64>,
) -> AppResult<()> {
    let created = consultations::create(
        conn,
        ConsultationData {
            patient_id: patient_id.into(),
            consulted_at: consulted_at.into(),
            type_consultation: Some("controle".into()),
            motif: Some(motif.into()),
            symptomes: Some("Aucun signe d'alerte".into()),
            temperature_c: Some(36.8),
            poids_kg: Some(weight),
            taille_cm: Some(height),
            perimetre_cranien_cm: head,
            frequence_cardiaque: Some(110),
            frequence_respiratoire: Some(28),
            autres_observations: None,
            examen_clinique: Some("Examen clinique sans particularité (démo).".into()),
            observations: None,
            diagnostic: Some("Enfant en bonne santé apparente".into()),
            diagnostic_differentiel: None,
            suivi_date: Some(iso_date(today() + Duration::days(90))),
            instructions_suivi: Some("Contrôle dans 3 mois.".into()),
            notes: Some("Consultation générée pour la démonstration.".into()),
        },
    )?;
    consultations::finalize(conn, &created.record.id)?;
    Ok(())
}

/// Seeds three fictional Tunisian pediatric dossiers with growth curves spanning infancy → school age.
pub fn seed(conn: &Connection) -> AppResult<DemoSeedResult> {
    if already_seeded(conn)? {
        return Ok(DemoSeedResult {
            already_seeded: true,
            patients_created: 0,
            measurements_created: 0,
            consultations_created: 0,
            appointments_created: 0,
            vaccinations_created: 0,
            patient_names: vec![],
        });
    }

    let mut patients_created = 0;
    let mut measurements_created = 0;
    let mut consultations_created = 0;
    let mut appointments_created = 0;
    let mut vaccinations_created = 0;
    let mut patient_names = Vec::new();

    // 1) Infant boy ~18 months — weight/height/HC series
    let birth_infant = months_ago(18);
    let id_infant = create_patient(
        conn,
        "Trabelsi",
        "Youssef",
        birth_infant,
        "M",
        "Nourrisson fictif pour courbe de croissance (PC inclus).",
    )?;
    patients_created += 1;
    patient_names.push("Youssef Trabelsi".into());
    measurements_created += add_measurements(
        conn,
        &id_infant,
        birth_infant,
        &[
            MeasurementSpec { age_months: 0, weight_kg: 3.4, height_cm: 50.0, head_cm: Some(34.6) },
            MeasurementSpec { age_months: 2, weight_kg: 5.5, height_cm: 58.0, head_cm: Some(39.0) },
            MeasurementSpec { age_months: 4, weight_kg: 6.9, height_cm: 63.5, head_cm: Some(41.5) },
            MeasurementSpec { age_months: 6, weight_kg: 7.8, height_cm: 67.2, head_cm: Some(43.2) },
            MeasurementSpec { age_months: 9, weight_kg: 8.9, height_cm: 71.5, head_cm: Some(44.8) },
            MeasurementSpec { age_months: 12, weight_kg: 9.7, height_cm: 75.5, head_cm: Some(46.0) },
            MeasurementSpec { age_months: 15, weight_kg: 10.4, height_cm: 79.0, head_cm: Some(46.7) },
            MeasurementSpec { age_months: 18, weight_kg: 11.0, height_cm: 82.0, head_cm: Some(47.3) },
        ],
    )?;
    finalize_visit(
        conn,
        &id_infant,
        &iso_datetime(today() - Duration::days(7), 9, 30),
        "Suivi de croissance à 18 mois",
        11.0,
        82.0,
        Some(47.3),
    )?;
    consultations_created += 1;
    vaccinations::upsert(
        conn,
        None,
        VaccinationData {
            patient_id: id_infant.clone(),
            vaccine_code: Some("BCG".into()),
            vaccine_name: "BCG".into(),
            dose_number: Some(1),
            status: "done".into(),
            administered_at: Some(iso_date(birth_infant + Duration::days(3))),
            next_due_at: None,
            lot_number: Some("DEMO-BCG-01".into()),
            observations: Some("Dose de démonstration".into()),
        },
    )?;
    vaccinations_created += 1;
    appointments::create(
        conn,
        AppointmentData {
            patient_id: id_infant,
            starts_at: iso_datetime(today() + Duration::days(14), 10, 0),
            duration_minutes: 20,
            reason: Some("Contrôle 18 mois".into()),
            notes: Some("RDV démo".into()),
            status: "confirmed".into(),
        },
    )?;
    appointments_created += 1;

    // 2) Preschool girl ~4.5 years — slight faltering then catch-up
    let birth_girl = months_ago(54);
    let id_girl = create_patient(
        conn,
        "Gharbi",
        "Sara",
        birth_girl,
        "F",
        "Enfant d'âge préscolaire ; légère inflexion puis rattrapage.",
    )?;
    patients_created += 1;
    patient_names.push("Sara Gharbi".into());
    measurements_created += add_measurements(
        conn,
        &id_girl,
        birth_girl,
        &[
            MeasurementSpec { age_months: 6, weight_kg: 7.2, height_cm: 65.0, head_cm: Some(42.5) },
            MeasurementSpec { age_months: 12, weight_kg: 8.8, height_cm: 72.5, head_cm: Some(44.8) },
            MeasurementSpec { age_months: 18, weight_kg: 9.6, height_cm: 78.0, head_cm: Some(45.8) },
            MeasurementSpec { age_months: 24, weight_kg: 10.4, height_cm: 83.0, head_cm: Some(46.5) },
            MeasurementSpec { age_months: 30, weight_kg: 11.2, height_cm: 87.5, head_cm: Some(47.0) },
            MeasurementSpec { age_months: 36, weight_kg: 12.0, height_cm: 92.0, head_cm: Some(47.5) },
            MeasurementSpec { age_months: 42, weight_kg: 13.5, height_cm: 97.0, head_cm: Some(48.0) },
            MeasurementSpec { age_months: 48, weight_kg: 15.0, height_cm: 102.0, head_cm: Some(48.5) },
            MeasurementSpec { age_months: 54, weight_kg: 16.2, height_cm: 106.0, head_cm: None },
        ],
    )?;
    finalize_visit(
        conn,
        &id_girl,
        &iso_datetime(today() - Duration::days(21), 11, 0),
        "Bilan des 4 ans et demi",
        16.2,
        106.0,
        None,
    )?;
    consultations_created += 1;
    appointments::create(
        conn,
        AppointmentData {
            patient_id: id_girl,
            starts_at: iso_datetime(today() + Duration::days(3), 15, 30),
            duration_minutes: 15,
            reason: Some("Vaccination rappel".into()),
            notes: None,
            status: "pending".into(),
        },
    )?;
    appointments_created += 1;

    // 3) School-age boy ~8 years — BMI / height-for-age (no HC)
    let birth_school = months_ago(96);
    let id_school = create_patient(
        conn,
        "Jebali",
        "Adam",
        birth_school,
        "M",
        "Écolier fictif pour IMC et taille pour âge (PC hors plage OMS).",
    )?;
    patients_created += 1;
    patient_names.push("Adam Jebali".into());
    measurements_created += add_measurements(
        conn,
        &id_school,
        birth_school,
        &[
            MeasurementSpec { age_months: 24, weight_kg: 12.5, height_cm: 87.0, head_cm: Some(48.0) },
            MeasurementSpec { age_months: 36, weight_kg: 14.5, height_cm: 96.0, head_cm: Some(49.0) },
            MeasurementSpec { age_months: 48, weight_kg: 16.8, height_cm: 104.0, head_cm: None },
            MeasurementSpec { age_months: 60, weight_kg: 19.0, height_cm: 111.0, head_cm: None },
            MeasurementSpec { age_months: 72, weight_kg: 22.0, height_cm: 118.0, head_cm: None },
            MeasurementSpec { age_months: 84, weight_kg: 25.5, height_cm: 125.0, head_cm: None },
            MeasurementSpec { age_months: 96, weight_kg: 28.0, height_cm: 130.5, head_cm: None },
        ],
    )?;
    finalize_visit(
        conn,
        &id_school,
        &iso_datetime(today() - Duration::days(40), 16, 15),
        "Certificat scolaire / suivi croissance",
        28.0,
        130.5,
        None,
    )?;
    consultations_created += 1;

    audit::log(
        conn,
        "demo.seed",
        "system",
        None,
        json!({
            "patients": patients_created,
            "measurements": measurements_created,
        }),
    )?;

    Ok(DemoSeedResult {
        already_seeded: false,
        patients_created,
        measurements_created,
        consultations_created,
        appointments_created,
        vaccinations_created,
        patient_names,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::application::initialize_database;

    #[test]
    fn seed_is_idempotent() {
        let mut conn = Connection::open_in_memory().unwrap();
        initialize_database(&mut conn).unwrap();
        // Doctor not required for patient create, but session isn't involved here.
        let first = seed(&conn).unwrap();
        assert!(!first.already_seeded);
        assert_eq!(first.patients_created, 3);
        assert!(first.measurements_created > 10);

        let second = seed(&conn).unwrap();
        assert!(second.already_seeded);
        assert_eq!(second.patients_created, 0);
    }
}
