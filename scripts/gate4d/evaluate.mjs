import { readFileSync } from "node:fs";
import { exposure, feeDrag, minimum, payoff, reportWindow, SOL, TIERS } from "./risk.mjs";

const rows = readFileSync(process.argv[2], "utf8").trim().split("\n").map(line => JSON.parse(line));
const snapshots = rows.filter(row => row.type === "snapshot");
const bigJSON = value => JSON.stringify(value, (_, field) => typeof field === "bigint" ? field.toString() : field);
const solutions = [];

for (const market of new Set(snapshots.map(row => row.market))) {
  const observed = snapshots.filter(row => row.market === market);
  const sources = ["pump", "dlmm"];
  const samples = Object.fromEntries(sources.map(source => [source, reportWindow(observed, [source])]));
  const joint = reportWindow(observed, sources);
  const ages = rows.filter(row => row.market === market && row.timestamp &&
    ["migration", "secondary-age-lower-bound"].includes(row.type))
    .map(row => observed.at(-1).timestamp - Number(row.timestamp));
  solutions.push({ market, samples, joint, youngestProvenAgeSeconds: ages.length === 2 ? Math.min(...ages) : null });
  if (!joint.complete) continue;
  const effectiveDepth = minimum(joint.metrics.pump.minDepth, joint.metrics.dlmm.minDepth);
  const depth = [joint.metrics.pump.minDepth, joint.metrics.dlmm.minDepth];
  const venues = depth.map((turnover, i) => ({ turnover, feeBps: i ? 20n : 25n, recapturedBps: 0n }));
  for (const tier of TIERS) {
    for (const withdrawalPercent of [0n, 50n, 90n]) {
      const stressedDepth = effectiveDepth * (100n - withdrawalPercent) / 100n;
      const exposureLimits = exposure({ depth: stressedDepth, capital: 10n * SOL, tier });
      const pilotLimits = exposure({ depth: stressedDepth, capital: 10n * SOL, tier, liabilityBudget: SOL / 10n });
      const extraction = [100n, 400n, 800n, 1600n].map(moveBps => ({
        moveBps, baseline: payoff({ margin: exposureLimits.fundedMargin, leverage: tier.leverage, moveBps }).net,
        pilot: payoff({ margin: pilotLimits.fundedMargin, leverage: tier.leverage, moveBps }).net,
      }));
      const feeAfterWithdrawal = recapturedBps => feeDrag(venues.map(venue => ({
        ...venue, turnover: venue.turnover * (100n - withdrawalPercent) / 100n, recapturedBps,
      })));
      solutions.push({ market, tier: tier.leverage, withdrawalPercent, depth: stressedDepth, exposureLimits, pilotLimits,
        extraction, twoVenueOnePercentFeeDrag: [0n, 9000n, 10000n].map(feeAfterWithdrawal),
        weakVenueOnlyFeeDrag: feeDrag([{ ...venues[1], turnover: stressedDepth, recapturedBps: 9000n }]),
        twelveIndependentOnePercentSettlements: 12n * extraction[0].pilot });
    }
  }
}
for (const row of solutions) console.log(bigJSON(row));
