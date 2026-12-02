use adaptive_perps::math::{
    pnl::{Position, Reason, Side, Terms},
    MathResult,
};
use serde_json::{json, Value};

fn number<T: std::str::FromStr>(row: &Value, field: &str) -> T
where
    T::Err: std::fmt::Debug,
{
    row[field].as_str().unwrap().parse().unwrap()
}

fn quote(row: &Value) -> MathResult<Value> {
    let terms = &row["terms"];
    let position = Position::new(
        number(row, "margin"),
        number(row, "leverage"),
        number(row, "entry"),
        match row["side"].as_str().unwrap() {
            "long" => Side::Long,
            "short" => Side::Short,
            _ => unreachable!(),
        },
        Terms {
            cap: number(terms, "cap"),
            open_bps: number(terms, "openBps"),
            close_bps: number(terms, "closeBps"),
            ko_bps: number(terms, "koBps"),
            reward_cap: number(terms, "rewardCap"),
        },
    )?;
    let quote = position.settle(
        number(row, "mark"),
        row["permissionless"].as_bool().unwrap(),
    )?;
    Ok(json!({
        "notional": position.notional().to_string(),
        "reserve": position.reserve().to_string(),
        "openFee": position.open_fee.to_string(),
        "pnl": quote.pnl.to_string(),
        "gross": quote.gross.to_string(),
        "closeFee": quote.close_fee.to_string(),
        "reward": quote.reward.to_string(),
        "payout": quote.payout.to_string(),
        "reason": match quote.reason {
            Reason::Knockout => "KO",
            Reason::Cap => "CAP",
            Reason::Voluntary => "VOLUNTARY",
        },
    }))
}

#[test]
fn settlement_matches_golden_corpus() {
    let corpus: Value =
        serde_json::from_str(include_str!("../../../tests/fixtures/golden_vectors.json")).unwrap();
    assert_eq!(corpus["schema_version"], 1);
    for case in corpus["settlement"].as_array().unwrap() {
        let actual =
            quote(&case["input"]).unwrap_or_else(|error| json!({"error": format!("{error:?}")}));
        assert_eq!(actual, case["expected"], "{}", case["name"]);
    }
}

#[test]
fn shares_and_twap_match_golden_corpus() {
    use adaptive_perps::math::{shares::Pool, twap::twap};

    let corpus: Value =
        serde_json::from_str(include_str!("../../../tests/fixtures/golden_vectors.json")).unwrap();
    for case in corpus["shares"].as_array().unwrap() {
        let pool = Pool {
            capital: number(case, "capital"),
            shares: number(case, "shares"),
            reserved: number(case, "reserve"),
            open_interest: number(case, "oi"),
        };
        let amount = number(case, "amount");
        let limit = number(case, "min");
        let actual = match case["op"].as_str().unwrap() {
            "mint" => pool.mint(amount, limit),
            "redeem" => pool.redeem(amount, limit),
            _ => unreachable!(),
        };
        check_numeric(actual, case);
    }
    for case in corpus["twap"].as_array().unwrap() {
        let observations = case["observations"]
            .as_array()
            .unwrap()
            .iter()
            .map(|row| {
                (
                    row[0].as_str().unwrap().parse().unwrap(),
                    row[1].as_str().unwrap().parse().unwrap(),
                )
            })
            .collect::<Vec<_>>();
        check_numeric(
            twap(
                &observations,
                number(case, "end"),
                number(case, "window"),
                number(case, "max_gap"),
            ),
            case,
        );
    }
}

fn check_numeric(actual: MathResult<impl ToString>, case: &Value) {
    match actual {
        Ok(value) => assert_eq!(
            value.to_string(),
            case["expected"].as_str().unwrap(),
            "{}",
            case["name"]
        ),
        Err(error) => assert_eq!(
            format!("{error:?}"),
            case["error"].as_str().unwrap(),
            "{}",
            case["name"]
        ),
    }
}
