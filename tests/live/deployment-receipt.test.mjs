import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import anchor from "@coral-xyz/anchor";
import { PublicKey } from "@solana/web3.js";
import { LOADER } from "../../services/deploy/upload-plan.mjs";
import { findDeploymentReceipt } from "../../services/deploy/deployment-receipt.mjs";

test("receipt verifies the signed loader deployment in Agave v1 RPC JSON", async () => {
  const program = PublicKey.unique();
  const programData = PublicKey.findProgramAddressSync([program.toBuffer()], LOADER)[0];
  const signature = anchor.utils.bytes.bs58.encode(Buffer.alloc(64, 5));
  const data = Buffer.alloc(12);
  data.writeUInt32LE(2);
  data.writeBigUInt64LE(640832n, 4);
  const instruction = { programIdIndex: 3, accounts: [0, 1, 2], data: anchor.utils.bytes.bs58.encode(data) };
  const keys = [PublicKey.unique(), programData, program, LOADER].map(key => key.toBase58());
  const result = { version: 1, slot: 9, meta: { err: null }, transaction: {
    signatures: [signature], message: { accountKeys: keys, instructions: [instruction] },
  } };
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const request = JSON.parse(Buffer.concat(chunks));
    res.setHeader("content-type", "application/json");
    if (request.method !== "getTransaction" || request.params[0] !== signature
        || request.params[1].maxSupportedTransactionVersion !== 1 || request.params[1].encoding !== "json") {
      res.statusCode = 400;
      res.end();
      return;
    }
    res.end(JSON.stringify({ result }));
  });
  try {
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    const connection = { rpcEndpoint: `http://127.0.0.1:${server.address().port}`,
      getSignaturesForAddress: async () => [{ signature, err: null }] };
    assert.deepEqual(await findDeploymentReceipt(connection, program), { signature, slot: 9 });
    // An active oracle pushes the deployment outside the bounded newest-signature window.
    connection.getSignaturesForAddress = async () => [];
    await assert.rejects(findDeploymentReceipt(connection, program), /receipt is unavailable/);
    assert.deepEqual(await findDeploymentReceipt(connection, program, signature), { signature, slot: 9 });
    instruction.accounts[2] = 1;
    await assert.rejects(findDeploymentReceipt(connection, program, signature), /receipt is unavailable/);
  } finally {
    server.close();
  }
});
