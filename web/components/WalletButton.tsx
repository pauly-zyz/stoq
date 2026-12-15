'use client';
import { useConnect, useConnection, useConnectors, useDisconnect, useSwitchChain } from 'wagmi';
import { Button } from './ui';
import { config } from '@/lib/config';

export function WalletButton() {
  const conn = useConnection();
  const connectors = useConnectors();
  const { mutate: connect, isPending } = useConnect();
  const { mutate: disconnect } = useDisconnect();
  const { mutate: switchChain } = useSwitchChain();

  if (conn.status === 'connected' && conn.address) {
    const wrong = conn.chainId !== config.chain.id;
    return (
      <div className="flex items-center gap-2">
        {wrong && (
          <Button variant="ghost" onClick={() => switchChain({ chainId: config.chain.id })}>
            Switch to {config.chain.name}
          </Button>
        )}
        <Button variant="ghost" onClick={() => disconnect()} title="Gas wallet (ECDSA). It pays fees but cannot authorize vault actions.">
          {conn.address.slice(0, 6)}…{conn.address.slice(-4)}
        </Button>
      </div>
    );
  }
  const injected = connectors[0];
  return (
    <Button variant="ghost" disabled={!injected || isPending} onClick={() => injected && connect({ connector: injected })}>
      {isPending ? 'Connecting…' : 'Connect gas wallet'}
    </Button>
  );
}
