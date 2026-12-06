// Exact R3G contract source scope; NOT source integrity or execution approval.
import {PublicKey} from "@solana/web3.js";
const key=s=>new PublicKey(s);
const STONK=key("6GmAFSYs4gk3FDao5FzzySQpPZaWsa4rUJHacpMpUNgx"),POOL=key("zxTpi4BtaWX3mgdAPoezkMD1hxx8CdeCfrqXMWvSCLX"),DLMM=key("LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo"),PUMP=key("6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P"),AMM=key("pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA"),WSOL=key("So11111111111111111111111111111111111111112");
export function multivenueSourceAllowed(mint,pool,program){
 if(![mint,pool,program].every(x=>x instanceof PublicKey))return false;
 if(program.equals(DLMM))return mint.equals(STONK)&&pool.equals(POOL);
 if(!program.equals(AMM))return false;
 const creator=PublicKey.findProgramAddressSync([Buffer.from("pool-authority"),mint.toBuffer()],PUMP)[0];
 return pool.equals(PublicKey.findProgramAddressSync([Buffer.from("pool"),Buffer.alloc(2),creator.toBuffer(),mint.toBuffer(),WSOL.toBuffer()],AMM)[0]);
}
