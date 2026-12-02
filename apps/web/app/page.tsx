import { readLocalBalances } from "@adaptive-perps/sdk/local-balances";

export const metadata = { title: "Dardo" };

function formatSol(lamports: bigint) {
  const whole = lamports / 1_000_000_000n;
  const fraction = (lamports % 1_000_000_000n).toString().padStart(9, "0").replace(/0+$/, "");
  return `${whole}${fraction ? `.${fraction}` : ""} SOL`;
}

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ market?: string; owner?: string }>;
}) {
  const local = process.env.DARDO_LOCAL_READS === "1";
  const { market = "", owner = "" } = await searchParams;
  const requested = local && Boolean(market && owner);
  const balances = requested
    ? await readLocalBalances(market, owner).catch(() => null)
    : null;

  return (
    <main>
      <h1>Dardo</h1>
      {local ? (
        <>
          <p>Localnet · TEST FIXTURE</p>
          <form action="/">
            <label>Market address <input name="market" required defaultValue={market} /></label>{" "}
            <label>Trader address <input name="owner" required defaultValue={owner} /></label>{" "}
            <button type="submit">Load balances</button>
          </form>
          {requested && !balances && <p role="alert">Could not read the market and margin accounts from the local validator.</p>}
          {balances && (
            <section aria-label="Confirmed balances">
              <p>Confirmed at slot {balances.slot}</p>
              <dl>
                <dt>LP capital</dt><dd>{formatSol(balances.capital)}</dd>
                <dt>Reserved maximum profit</dt><dd>{formatSol(balances.reserved)}</dd>
                <dt>Unreserved LP capital</dt><dd>{formatSol(balances.available)}</dd>
                <dt>Available margin</dt><dd>{formatSol(balances.marginFree)}</dd>
                <dt>Locked margin</dt><dd>{formatSol(balances.marginLocked)}</dd>
                <dt>Protocol fees</dt><dd>{formatSol(balances.fees)}</dd>
              </dl>
              {balances.lpLocked && <p>LP deposits and withdrawals are locked while positions remain open.</p>}
            </section>
          )}
        </>
      ) : <p>Local balances require a running fixture validator.</p>}
    </main>
  );
}
