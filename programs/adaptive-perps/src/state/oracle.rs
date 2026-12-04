use anchor_lang::prelude::*;

use crate::math::valid_price;

pub const PRICE_FEED: &[u8] = b"price-feed";
pub const SOURCE_CONFIG: &[u8] = b"source-config";
pub const DUAL_SOURCE: &[u8] = b"dual-source";
pub const DUAL_FEED: &[u8] = b"dual-price-feed";

#[account]
#[derive(InitSpace)]
pub struct DualSourceConfig {
    pub market: Pubkey,
    pub primary: Pubkey,
    pub pool: Pubkey,
    pub source_program: Pubkey,
    pub publisher: Pubkey,
    pub created_at: i64,
    pub max_disagreement_bps: u16,
    pub max_leverage: u8,
    // Governance commits to an external reviewed evidence artifact.
    // Nonzero hash does NOT establish economic independence on chain.
    pub evidence_hash: [u8;32],
}

pub const HISTORY: usize = 64;
const MIN_CADENCE: i64 = 5;
const MAX_GAP: i64 = 10;
const MAX_AGE: i64 = 15;
const RECOVERY: u8 = 3;

#[account]
#[derive(InitSpace)]
pub struct SourceConfig {
    pub market: Pubkey,
    pub pool: Pubkey,
    pub source_program: Pubkey,
    pub publisher: Pubkey,
    pub created_at: i64,
    pub version: u16,
    pub network: SourceNetwork,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace)]
pub enum SourceNetwork {
    Mainnet,
    Devnet,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, InitSpace)]
pub enum OracleStatus {
    Warmup,
    Active,
    ReduceOnly,
    Halted,
}

#[zero_copy]
#[repr(C)]
#[derive(Default)]
pub struct Observation {
    pub mark_lo: u64,
    pub mark_hi: u64,
    pub timestamp: i64,
    pub sequence: u64,
}

impl Observation {
    pub fn mark(&self) -> u128 {
        (u128::from(self.mark_hi) << 64) | u128::from(self.mark_lo)
    }
}

#[derive(AnchorSerialize, AnchorDeserialize)]
pub struct PriceUpdate {
    pub pool: Pubkey,
    pub source_program: Pubkey,
    pub version: u16,
    pub network: SourceNetwork,
    pub source_slot: u64,
    pub timestamp: i64,
    pub sequence: u64,
    pub mark: u128,
    pub depth: u64,
    pub volatility_bps: u16,
    pub source_valid: bool,
}

#[account(zero_copy)]
#[repr(C)]
pub struct PriceFeed {
    pub market: Pubkey,
    pub source: Pubkey,
    pub publisher: Pubkey,
    pub source_created_at: i64,
    pub latest: Observation,
    pub source_slot: u64,
    pub received_at: i64,
    pub depth: u64,
    pub last_good: Observation,
    pub reported_volatility_bps: u16,
    pub source_valid: u8,
    pub status: u8,
    pub coherent: u8,
    pub head: u8,
    pub len: u8,
    pub padding: u8,
    pub history: [Observation; HISTORY],
}

#[account(zero_copy)]
#[repr(C)]
pub struct DualPriceFeed {
    pub inner: PriceFeed,
    pub secondary_publisher: Pubkey,
}

#[event]
pub struct DualPriceObserved {
    pub market: Pubkey,
    pub sequence: u64,
    pub primary_mark: u128,
    pub secondary_mark: u128,
    pub disagreement_bps: u16,
    pub status: OracleStatus,
}

#[derive(Clone, Copy)]
pub struct Assessment {
    pub status: OracleStatus,
    pub fast: u128,
    pub slow: u128,
    pub volatility_bps: u16,
}

impl Assessment {
    fn unavailable(status: OracleStatus) -> Self {
        Self {
            status,
            fast: 0,
            slow: 0,
            volatility_bps: 0,
        }
    }
}

impl PriceFeed {
    pub fn record(
        &mut self,
        source: &SourceConfig,
        update: PriceUpdate,
        now: i64,
    ) -> Result<Assessment> {
        require!(
            update.pool == source.pool
                && update.source_program == source.source_program
                && update.version == source.version
                && update.network == source.network,
            OracleError::WrongSource
        );
        require!(
            update.sequence
                == self
                    .latest
                    .sequence
                    .checked_add(1)
                    .ok_or(OracleError::InvalidSequence)?
                && update.source_slot > self.source_slot,
            OracleError::InvalidSequence
        );
        let age = now
            .checked_sub(update.timestamp)
            .ok_or(OracleError::InvalidTimestamp)?;
        let gap = update
            .timestamp
            .checked_sub(self.latest.timestamp)
            .ok_or(OracleError::InvalidTimestamp)?;
        require!(
            update.timestamp >= self.source_created_at
                && (0..=MAX_AGE).contains(&age)
                && (self.latest.sequence == 0 || (gap >= MIN_CADENCE && now >= self.received_at)),
            OracleError::InvalidTimestamp
        );
        require!(valid_price(update.mark), OracleError::BadObservation);

        let expired = self.len > 0 && !self.fresh(now);
        if self.len > 0 && gap > MAX_GAP {
            self.len = 0;
            self.head = 0;
            self.status = OracleStatus::Warmup as u8;
            self.coherent = 0;
        } else if expired {
            self.status = OracleStatus::Halted as u8;
            self.coherent = 0;
        }
        self.latest = Observation {
            mark_lo: update.mark as u64,
            mark_hi: (update.mark >> 64) as u64,
            timestamp: update.timestamp,
            sequence: update.sequence,
        };
        self.source_slot = update.source_slot;
        self.received_at = now;
        self.depth = update.depth;
        self.reported_volatility_bps = update.volatility_bps;
        self.source_valid = u8::from(update.source_valid && update.depth > 0);
        if self.source_valid == 0 {
            self.len = 0;
            self.head = 0;
            self.status = OracleStatus::Halted as u8;
            self.coherent = 0;
            return Ok(Assessment::unavailable(OracleStatus::Halted));
        }
        self.history[usize::from(self.head)] = self.latest;
        self.head = ((usize::from(self.head) + 1) % HISTORY) as u8;
        self.len = self.len.saturating_add(1).min(HISTORY as u8);

        let mut assessment = self.evaluate(now);
        match assessment.status {
            OracleStatus::Active => {
                self.coherent = self.coherent.saturating_add(1).min(RECOVERY);
                if self.coherent >= RECOVERY {
                    self.status = OracleStatus::Active as u8;
                    self.last_good = self.latest;
                }
            }
            OracleStatus::ReduceOnly => {
                if self.status != OracleStatus::Halted as u8 {
                    self.status = OracleStatus::ReduceOnly as u8;
                }
                self.coherent = 0;
            }
            status => {
                self.status = status as u8;
                self.coherent = 0;
            }
        }
        assessment.status = self.stored_status();
        Ok(assessment)
    }

    fn stored_status(&self) -> OracleStatus {
        match self.status {
            0 => OracleStatus::Warmup,
            1 => OracleStatus::Active,
            2 => OracleStatus::ReduceOnly,
            _ => OracleStatus::Halted,
        }
    }

    pub fn effective(&self, now: i64) -> Assessment {
        let mut assessment = self.evaluate(now);
        assessment.status = match (self.stored_status(), assessment.status) {
            (_, OracleStatus::Halted) | (OracleStatus::Halted, _) => OracleStatus::Halted,
            (_, OracleStatus::Warmup) | (OracleStatus::Warmup, _) => OracleStatus::Warmup,
            (_, OracleStatus::ReduceOnly) | (OracleStatus::ReduceOnly, _) => {
                OracleStatus::ReduceOnly
            }
            _ => OracleStatus::Active,
        };
        assessment
    }

    fn fresh(&self, now: i64) -> bool {
        [self.received_at, self.latest.timestamp]
            .iter()
            .all(|timestamp| {
                now.checked_sub(*timestamp)
                    .is_some_and(|age| (0..=MAX_AGE).contains(&age))
            })
    }

    fn evaluate(&self, now: i64) -> Assessment {
        if self.latest.sequence == 0 {
            return Assessment::unavailable(OracleStatus::Warmup);
        }
        if !self.fresh(now) || self.source_valid != 1 {
            return Assessment::unavailable(OracleStatus::Halted);
        }
        let slow_start = now - 300;
        let fast_start = now - 30;
        let oldest = (usize::from(self.head) + HISTORY - usize::from(self.len)) % HISTORY;
        if self.history[oldest].timestamp > slow_start {
            return Assessment::unavailable(OracleStatus::Warmup);
        }
        let mut fast = 0;
        let mut slow = 0;
        let mut volatility = self.reported_volatility_bps;
        for i in 0..usize::from(self.len) {
            let sample = self.history[(oldest + i) % HISTORY];
            let end = if i + 1 < usize::from(self.len) {
                let next = self.history[(oldest + i + 1) % HISTORY];
                if next.timestamp >= slow_start {
                    volatility = volatility.max(deviation(next.mark(), sample.mark()));
                }
                next.timestamp
            } else {
                now
            };
            slow += sample.mark() * u128::from(duration(end, sample.timestamp.max(slow_start)));
            fast += sample.mark() * u128::from(duration(end, sample.timestamp.max(fast_start)));
        }
        let slow = slow / 300;
        let fast = fast / 30;
        let spot_fast = deviation(self.latest.mark(), fast);
        let fast_slow = deviation(fast, slow);
        let status = if spot_fast > 300 || fast_slow > 400 {
            OracleStatus::Halted
        } else if spot_fast > 100 || fast_slow > 200 {
            OracleStatus::ReduceOnly
        } else {
            OracleStatus::Active
        };
        Assessment {
            status,
            fast,
            slow,
            volatility_bps: volatility,
        }
    }
}

fn duration(end: i64, start: i64) -> u64 {
    end.saturating_sub(start).max(0) as u64
}

fn deviation(mark: u128, reference: u128) -> u16 {
    if reference == 0 {
        return u16::MAX;
    }
    let product = mark.abs_diff(reference) * 10_000;
    let bps = product / reference + u128::from(product % reference != 0);
    u16::try_from(bps).unwrap_or(u16::MAX)
}

#[event]
pub struct PriceObserved {
    pub market: Pubkey,
    pub sequence: u64,
    pub status: OracleStatus,
    pub fast: u128,
    pub slow: u128,
    pub volatility_bps: u16,
}

#[error_code(offset = 6400)]
pub enum OracleError {
    #[msg("Observation does not match the registered price source")]
    WrongSource,
    #[msg("Observation sequence or source slot did not advance")]
    InvalidSequence,
    #[msg("Observation timestamp is outside the accepted range")]
    InvalidTimestamp,
    #[msg("Observation price is outside V2 bounds")]
    BadObservation,
    #[msg("Oracle is warming up or recovering")]
    Warmup,
    #[msg("Oracle is reduce-only")]
    ReduceOnly,
    #[msg("Oracle is halted")]
    Halted,
    #[msg("Feed address or ownership does not match its market")]
    InvalidFeed,
    #[msg("The registered price publisher cannot act on positions in this market")]
    PublisherConflict,
}
