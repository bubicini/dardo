// Default quote target only; the on-chain policy is the absolute limit.
export function pilotReserveTarget(notional:bigint,margin:bigint):bigint {
  const proportional=(notional+4n)/5n;
  const marginTarget=margin*10n;
  return proportional>marginTarget?proportional:marginTarget;
}
