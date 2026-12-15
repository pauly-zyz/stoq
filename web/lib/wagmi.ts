'use client';
import { createConfig, http } from 'wagmi';
import { injected } from 'wagmi/connectors';
import { createPublicClient, http as viemHttp } from 'viem';
import { config } from './config';

export const wagmiConfig = createConfig({
  chains: [config.chain],
  connectors: [injected()],
  transports: { [config.chain.id]: http(config.chain.rpcUrls.default.http[0]) },
  ssr: false,
});

export const publicClient = createPublicClient({ chain: config.chain, transport: viemHttp(config.chain.rpcUrls.default.http[0]) });
