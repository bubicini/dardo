import { readLocalBalances } from "@adaptive-perps/sdk/local-balances";
import { SessionRevoke } from "../components/session-revoke";

export const metadata = { title: "Dardo" };

function formatSol(lamports: bigint) {
  const whole = lamports / 1_000_000_000n;
  const fraction = (lamports % 1_000_000_000n).toString().padStart(9, "0").replace(/0+$/, "");
  return `${whole}${fraction ? `.${fraction}` : ""} SOL`;
}

export default async function LocalInspector({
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
          <p>{balances && !balances.fixture ? "Localnet · Registered source" : "Localnet · TEST FIXTURE"}</p>
          <form action="/">
            <label>Market address <input name="market" required defaultValue={market} /></label>{" "}
            <label>Trader address <input name="owner" required defaultValue={owner} /></label>{" "}
            <button type="submit">Load balances</button>
          </form>
          {requested && !balances && <p role="alert">Could not read the market and margin accounts from the local validator.</p>}
          {balances && (
            <section aria-label="Confirmed balances">
              <p>Confirmed at slot {balances.slot}</p>
              <p>Oracle reported status {balances.status}</p>
              <dl>
                <dt>LP capital</dt><dd>{formatSol(balances.capital)}</dd>
                <dt>Reserved maximum profit</dt><dd>{formatSol(balances.reserved)}</dd>
                <dt>Unreserved LP capital</dt><dd>{formatSol(balances.available)}</dd>
                <dt>Available margin</dt><dd>{formatSol(balances.marginFree)}</dd>
                <dt>Locked margin</dt><dd>{formatSol(balances.marginLocked)}</dd>
                <dt>Protocol fees</dt><dd>{formatSol(balances.fees)}</dd>
              </dl>
              {balances.grant && (
                <section aria-label="Session permissions">
                  <h2>Session permissions</h2>
                  <p>{!balances.grant.active ? "Revoked" : balances.grant.expired ? "Expired" : "Authorized"}</p>
                  <dl>
                    <dt>Delegate</dt><dd>{balances.grant.delegate}</dd>
                    <dt>Expiry slot</dt><dd>{balances.grant.expiry.toString()}</dd>
                    <dt>Spending</dt><dd>{formatSol(balances.grant.spent)} / {formatSol(balances.grant.budget)}</dd>
                    <dt>Orders</dt><dd>{balances.grant.orders} / {balances.grant.maxOrders}</dd>
                    <dt>Actions</dt><dd>{[balances.grant.allowOpen && "Open", balances.grant.allowClose && "Close"].filter(Boolean).join(", ")}</dd>
                  </dl>
                  {balances.grant.active && <SessionRevoke market={market} owner={owner} generation={balances.grant.generation.toString()} />}
                </section>
              )}
              {balances.lpLocked && <p>LP deposits and withdrawals are locked while positions remain open.</p>}
            </section>
          )}
        </>
      ) : <p>Local balances require a running fixture validator.</p>}
    </main>
  );
}
