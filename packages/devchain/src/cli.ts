// pnpm --filter @stoq/devchain start  -> anvil on :8545 with the full stack deployed (LOCAL ONLY)
import { deployStack, startAnvil } from './index.js';
const port = Number(process.env.PORT || 8545);
const p = await startAnvil(port);
const s = await deployStack(port, { feeBps: BigInt(process.env.FEE_BPS || 0) });
console.log(JSON.stringify({ rpc: `http://127.0.0.1:${port}`, chainId: 31337, ...s }, null, 2));
process.on('SIGINT', () => { p.kill(); process.exit(0); });
