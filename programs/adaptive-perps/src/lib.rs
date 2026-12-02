use anchor_lang::prelude::*;

pub mod instructions;
pub mod math;
pub mod risk;
pub mod state;

use instructions::markets::*;

declare_id!("GvLxkeuVj4ytT7YQEmRuAJqERcFqKmVWjiGKTk7oXEJM");

#[program]
pub mod adaptive_perps {
    use super::*;

    pub fn initialize_config(
        ctx: Context<InitializeConfig>,
        admin: Pubkey,
        risk_authority: Pubkey,
        max_leverage: u8,
    ) -> Result<()> {
        instructions::markets::initialize_config(ctx, admin, risk_authority, max_leverage)
    }

    pub fn propose_market(
        ctx: Context<ProposeMarket>,
        base_mint: Pubkey,
        version: u16,
    ) -> Result<()> {
        instructions::markets::propose_market(ctx, base_mint, version)
    }

    pub fn initialize_probe(ctx: Context<InitializeProbe>) -> Result<()> {
        ctx.accounts.probe.authority = ctx.accounts.authority.key();
        ctx.accounts.probe.value = 1;
        Ok(())
    }

    pub fn increment_probe(ctx: Context<IncrementProbe>) -> Result<()> {
        let probe = &mut ctx.accounts.probe;
        probe.value = probe.value.checked_add(1).ok_or(ProbeError::Overflow)?;
        Ok(())
    }
}

#[derive(Accounts)]
pub struct InitializeProbe<'info> {
    #[account(
        init,
        payer = authority,
        space = 8 + Probe::INIT_SPACE,
        seeds = [b"bootstrap-probe", authority.key().as_ref()],
        bump
    )]
    pub probe: Account<'info, Probe>,
    #[account(mut)]
    pub authority: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct IncrementProbe<'info> {
    #[account(mut, has_one = authority)]
    pub probe: Account<'info, Probe>,
    pub authority: Signer<'info>,
}

#[account]
#[derive(InitSpace)]
pub struct Probe {
    pub authority: Pubkey,
    pub value: u64,
}

#[error_code]
pub enum ProbeError {
    #[msg("The probe counter cannot increase further")]
    Overflow,
}
