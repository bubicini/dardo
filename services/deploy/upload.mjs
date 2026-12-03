import { pause } from "../live/runtime.mjs";
import { failureCategory, planChunks, signedWrite, writeTransaction, PRIORITY_MICROLAMPORTS } from "./upload-plan.mjs";
import { awaitBatch, remainingGroup, MAX_WRITE_ATTEMPTS, WRITE_GROUP_SIZE } from "./upload-confirm.mjs";

export async function uploadBuffer({ connection, binary, initialBytes, chunkSize, payer, authority, buffer, readBuffer,
  sleep = pause, report = details => console.log(JSON.stringify(details)) }) {
  const plan = planChunks(binary, initialBytes, chunkSize);
  report({ upload: "resume", chunkSize, verifiedChunks: plan.verifiedChunks, pendingChunks: plan.pending.length,
    totalChunks: plan.totalChunks, priorityMicroLamports: PRIORITY_MICROLAMPORTS });
  for (let start = 0; start < plan.pending.length; start += WRITE_GROUP_SIZE) {
    const group = plan.pending.slice(start, start + WRITE_GROUP_SIZE);
    let missing = group;
    for (let attempt = 1; missing.length && attempt <= MAX_WRITE_ATTEMPTS; attempt++) {
      let block;
      try { block = await connection.getLatestBlockhash("confirmed"); }
      catch (error) { throw new Error(`Upload blockhash RPC failed: ${failureCategory(error)}. Run gate4c status`); }
      const { blockhash, lastValidBlockHeight } = block;
      const context = { payer: payer.publicKey, authority: authority.publicKey, buffer, blockhash };
      // Validate the entire batch before any submission. Rebroadcasts reuse the same signed bytes.
      const packets = missing.map(({ offset, bytes }) => signedWrite(writeTransaction(context, offset, bytes), payer, authority));
      const signatures = [];
      for (const bytes of packets) {
        try { signatures.push(await connection.sendRawTransaction(bytes, { skipPreflight: false, preflightCommitment: "confirmed" })); }
        catch (error) { throw new Error(`Buffer write RPC stopped: ${failureCategory(error)}. Run gate4c status`); }
        await sleep(1250);
      }
      report({ upload: "submitted", attempt, count: signatures.length, lastValidBlockHeight });
      const confirmationRead = async operation => {
        try { return await operation(); }
        catch (error) { throw new Error(`Upload confirmation RPC failed: ${failureCategory(error)}. Run gate4c status`); }
      };
      const resolution = await awaitBatch({
        readStatuses: () => confirmationRead(async () => (await connection.getSignatureStatuses(signatures)).value),
        readHeight: () => confirmationRead(() => connection.getBlockHeight("finalized")),
        lastValidBlockHeight, count: signatures.length, sleep,
        onPending: details => report({ upload: "awaiting-confirmation", ...details }),
      });
      const data = await confirmationRead(() => readBuffer(resolution));
      planChunks(binary, data, chunkSize); // Reject unexpected bytes anywhere.
      missing = remainingGroup(group, data);
      if (resolution.commitment === "confirmed" && missing.length) {
        throw new Error("Confirmed writes not visible in buffer. Run gate4c status");
      }
      if (missing.length) report({ upload: "expired", attempt, remaining: missing.length });
    }
    if (missing.length) throw new Error("Bounded buffer retries exhausted. Run gate4c status");
    report({ upload: "confirmed", verifiedChunks: plan.verifiedChunks + start + group.length, totalChunks: plan.totalChunks });
  }
}
