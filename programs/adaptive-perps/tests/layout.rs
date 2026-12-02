use adaptive_perps::{
    instructions::session::SessionGrant,
    state::oracle::{PriceFeed, SourceConfig},
};
use anchor_lang::Space;

#[test]
fn gate_three_account_sizes_include_discriminator() {
    assert_eq!(8 + core::mem::size_of::<PriceFeed>(), 2256);
    assert_eq!(8 + SourceConfig::INIT_SPACE, 147);
    assert_eq!(8 + SessionGrant::INIT_SPACE, 132);
}
