// Decorative Merkle tree: root -> one-time key, with a signal travelling along the authentication path.
const X0 = 30;
const X1 = 450;
const YS = [40, 130, 220, 310];
const PATH = new Set(['0-0', '1-0', '2-1', '3-2']);

function pos(l: number, i: number): [number, number] {
  return [X0 + ((X1 - X0) * (i + 0.5)) / 2 ** l, YS[l]!];
}

export function MerkleArt() {
  const edges: { d: string; on: boolean }[] = [];
  for (let l = 0; l < 3; l++)
    for (let i = 0; i < 2 ** l; i++)
      for (const c of [2 * i, 2 * i + 1]) {
        const [ax, ay] = pos(l, i);
        const [bx, by] = pos(l + 1, c);
        const my = (ay + by) / 2;
        edges.push({ d: `M${ax} ${ay} C ${ax} ${my} ${bx} ${my} ${bx} ${by}`, on: PATH.has(`${l}-${i}`) && PATH.has(`${l + 1}-${c}`) });
      }
  const nodes: { x: number; y: number; l: number; on: boolean }[] = [];
  for (let l = 0; l < 4; l++) for (let i = 0; i < 2 ** l; i++) nodes.push({ ...xy(pos(l, i)), l, on: PATH.has(`${l}-${i}`) });
  const [rx, ry] = pos(0, 0);
  const [kx, ky] = pos(3, 2);
  return (
    <svg viewBox="0 0 480 370" className="h-auto w-full" role="img" aria-label="Merkle tree: one root commits to 1,024 one-time keys">
      {edges.map((e, k) => (
        <g key={k}>
          {e.on && <path d={e.d} stroke="#f5b841" strokeOpacity={0.18} strokeWidth={12} fill="none" />}
          <path d={e.d} stroke={e.on ? '#f5b841' : '#2b394d'} strokeWidth={e.on ? 3 : 1.5} fill="none" />
          {e.on && <path d={e.d} stroke="#ffe3a3" strokeWidth={3} fill="none" strokeLinecap="round" className="merkle-flow" />}
        </g>
      ))}
      {nodes.map((n, k) =>
        n.l === 3 ? (
          <rect key={k} x={n.x - 15} y={n.y - 15} width={30} height={30} rx={6} fill="#0b1018" stroke={n.on ? '#f5b841' : '#7b8aa3'} strokeWidth={n.on ? 3 : 1.5}
            className={n.on ? 'merkle-node' : 'merkle-leaf'} style={n.on ? undefined : { animationDelay: `${(k % 5) * 0.55}s` }} />
        ) : (
          <circle key={k} cx={n.x} cy={n.y} r={n.l === 0 ? 20 : 11} fill="#0b1018" stroke={n.on ? '#f5b841' : '#3a4a61'} strokeWidth={n.on ? 3 : 1.5}
            className={n.on ? 'merkle-node' : undefined} style={n.on ? { animationDelay: `${(3 - n.l) * 0.35}s` } : undefined} />
        ),
      )}
      <text x={rx + 32} y={ry + 5} fontFamily="ui-monospace, monospace" fontSize={13} fill="#7b8aa3">root (on-chain)</text>
      <text x={kx} y={ky + 42} textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize={13} fill="#f5b841">one-time key</text>
    </svg>
  );
}

function xy([x, y]: [number, number]) {
  return { x, y };
}
