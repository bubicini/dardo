# Toolchain and integrations

| Component | Version |
|---|---|
| Rust / Cargo (host) | 1.89.0 |
| Agave CLI and local validator | 4.5.0-rc.1 |
| cargo-build-sbf / platform-tools | 4.3.0 / v1.57 (SBF Rust 1.95.0-dev) |
| Anchor CLI / anchor-lang | 0.32.1 |
| Node / pnpm | 24.22.3 / 10.33.0 |
| LiteSVM / web3.js | 1.6.3 / 1.98.4 |
| Python in Cloud | 3.12.14 |
| Next.js / Playwright | 15.5.29 / 1.65.2 |
| Vercel CLI | 68.2.0 |

## Reproduce on Linux x86_64

Install the listed Rust and Node versions. Use the pinned pnpm version via
`npm install --global pnpm@10.33.0` when the global prefix is writable.
Run the pinned Solana bootstrap from the repository root.

```sh
toolchain_dir="$(pwd)/.toolchain"
bash scripts/bootstrap-sbpfv3-linux.sh "$toolchain_dir"
export PATH="$toolchain_dir/bin:$toolchain_dir/solana-release/bin:$PATH"
pnpm setup:check
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm verify
```

On managed Cloud, the installed tools are under `/workspace/work/toolchain`.
The Gate 4C review uses the separately bootstrapped SBPFv3 tools ahead of the historical tools on PATH.
The script sets the system Chromium executable for Playwright. On other Linux
machines, install Playwright browser system dependencies as needed. Cargo.lock
is resolved for the SBF Cargo version, with package Rust 1.84 compatibility
and a separate Rust 1.89 host compiler for IDL. No credentials are required by
`pnpm verify`.

- [Anchor release](https://www.anchor-lang.com/docs/updates/release-notes/0-32-1)
- [Agave release](https://github.com/anza-xyz/agave/releases/tag/v4.5.0-rc.1)
- [SBF platform tools release](https://github.com/anza-xyz/platform-tools/releases/tag/v1.57)
- [Playwright installation](https://playwright.dev/docs/intro)

## Integration checks

- GitHub is authenticated in Cloud. Connect a repository as `origin` once its destination and visibility are confirmed. [GitHub remotes](https://docs.github.com/en/get-started/git-basics/about-remote-repositories)
- Solana Developer MCP has a project config. The server responded to `initialize` and `tools/list`. The managed CLI did not auto-load the project config. Use `codex -c 'mcp_servers.solana-developer.url="https://mcp.solana.com/mcp"' mcp list` to verify the explicit CLI configuration. The project config enables documentation tools only. [Solana Developer MCP](https://mcp.solana.com/)
- Vercel CLI is installed in Cloud. The connected Vercel app returned an accessible scope. A target project and eligible free hosting remain to be selected before deployment. In Vercel, select `apps/web` as the Next.js project root. [Vercel CLI](https://vercel.com/docs/cli), [Vercel Hobby](https://vercel.com/docs/plans/hobby)
- The read-only `SOLANA_CLUSTER=devnet pnpm check:rpc` validates the Devnet genesis hash. With `HELIUS_API_KEY`, it selects the Helius Devnet RPC unless `DEVNET_RPC_URL` is provided. Secret values stay on the server and error output omits provider URLs. Live WebSocket and provider entitlements are pending credentials. [Helius key protection](https://www.helius.dev/docs/rpc/protect-your-keys), [Helius pricing](https://www.helius.dev/pricing)
