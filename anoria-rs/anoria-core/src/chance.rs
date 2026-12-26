//! What a game draws at random: who arrives in a house (`drawArrivingCitizen` in `src/shared/citizens/Citizen.js`) and who dies of poor
//! health. The server draws it from a seed of its own; a parity test gives back the draws of the game.

use crate::people::Citizen;
use crate::price::{PriceCatalog, PriceError};

pub trait Chance: Send {
    /// A number in [0, 1).
    fn draw(&mut self) -> f64;
    /// A draw of the month's trade with the partner cities.
    fn trade_draw(&mut self) -> f64 {
        self.draw()
    }
    /// A draw of a new year's climate, the city's.
    fn climate_draw(&mut self) -> f64 {
        self.draw()
    }
    /// A draw of a new year's climate, the world's.
    fn world_climate_draw(&mut self) -> f64 {
        self.draw()
    }
    /// Someone arriving in `house` at `turn`.
    fn newcomer(&mut self, catalog: &PriceCatalog, house: &str, turn: i64) -> Result<Citizen, PriceError>;
}

/// SplitMix64: the whole sequence follows from the seed.
pub struct Seeded(u64);

impl Seeded {
    pub fn new(seed: u64) -> Self {
        Self(seed)
    }

    /// Another sequence, which follows from this one. A game opened again takes a new one: from the same seed its next arrivals would be given the identity of people who already live
    /// in the city.
    pub fn branch(&mut self) -> Self {
        Self(self.next())
    }

    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut value = self.0;
        value = (value ^ (value >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        value = (value ^ (value >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        value ^ (value >> 31)
    }

    /// A version 4 uuid.
    fn uuid(&mut self) -> String {
        let (high, low) = (self.next(), self.next());
        format!(
            "{:08x}-{:04x}-4{:03x}-{:04x}-{:012x}",
            high >> 32,
            (high >> 16) & 0xffff,
            high & 0x0fff,
            0x8000 | ((low >> 48) & 0x3fff),
            low & 0xffff_ffff_ffff,
        )
    }
}

impl Chance for Seeded {
    fn draw(&mut self) -> f64 {
        // The 53 bits a float holds.
        (self.next() >> 11) as f64 / (1u64 << 53) as f64
    }

    fn newcomer(&mut self, catalog: &PriceCatalog, _: &str, turn: i64) -> Result<Citizen, PriceError> {
        let arrival = catalog.figure("citizens", "CITIZEN_ARRIVAL")?;
        let mut within = |field: &str, range: &serde_json::Value| {
            let bound = |name: &str| range[name].as_f64().ok_or_else(|| PriceError::new(format!("the arrival's {field} has no {name}")));
            let (min, max) = (bound("min")?, bound("max")?);
            Ok::<_, PriceError>(min + self.draw() * (max - min))
        };
        let convergence = within("convergence", &arrival["constitution"]["convergence"])?;
        let sensitivity = within("sensitivity", &arrival["constitution"]["sensitivity"])?;
        let health = within("health", &arrival["startingHealth"])?;
        let mental_health = within("mental health", &arrival["startingMentalHealth"])?;
        Ok(Citizen {
            id: self.uuid(),
            arrival_turn: turn,
            convergence,
            sensitivity,
            workplace_id: None,
            health,
            mental_health,
            severe_months: 0,
            invalid: false,
        })
    }
}
