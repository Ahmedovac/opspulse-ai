import React from 'react';
import { LiveServiceNode, LiveTopologyEdge } from '../types';

interface TopologyGraphProps {
  services: LiveServiceNode[];
  edges: LiveTopologyEdge[];
  selectedService: string | null;
  onSelectService: (service: string) => void;
  accentColor: string;
}

const NODE_POSITIONS: Record<string, { x: number; y: number }> = {
  'api-gateway': { x: 110, y: 120 },
  'auth-service': { x: 340, y: 46 },
  'billing-core': { x: 340, y: 120 },
  'telemetry-ingestor': { x: 340, y: 194 },
  'inference-worker': { x: 580, y: 194 },
};

function statusStroke(status: string): string {
  const s = status.toLowerCase();
  if (s === 'critical') {
    return '#ef4444';
  }
  if (s === 'degraded' || s === 'warning') {
    return '#f59e0b';
  }
  return '#22c55e';
}

export const TopologyGraph: React.FC<TopologyGraphProps> = ({
  services,
  edges,
  selectedService,
  onSelectService,
  accentColor,
}) => {
  const nodeMap = new Map(services.map((s) => [s.service, s]));

  return (
    <div
      data-testid="live-topology-graph"
      style={{
        background: 'rgba(15, 23, 42, 0.55)',
        border: '1px solid rgba(148, 163, 184, 0.18)',
        borderRadius: 10,
        padding: 12,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <span style={{ fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: '#cbd5e1' }}>
          Live Microservice Dependency Topology
        </span>
        <span style={{ fontSize: 11, opacity: 0.72 }}>Click any node to inspect live metrics</span>
      </div>

      <svg
        role="img"
        aria-label="Live microservice dependency topology graph"
        viewBox="0 0 700 245"
        style={{ width: '100%', height: 'auto', maxHeight: 250, display: 'block' }}
      >
        <defs>
          <marker id="opspulse-arrow" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto">
            <path d="M0,0 L0,6 L7,3 z" fill="rgba(148, 163, 184, 0.75)" />
          </marker>
        </defs>

        {edges.map((edge) => {
          const from = NODE_POSITIONS[edge.source];
          const to = NODE_POSITIONS[edge.target];
          if (!from || !to) {
            return null;
          }
          const x1 = from.x + 68;
          const y1 = from.y;
          const x2 = to.x - 74;
          const y2 = to.y;
          const mx = (x1 + x2) / 2;
          const my = (y1 + y2) / 2 - 6;
          const stroke = statusStroke(edge.status);

          return (
            <g key={`${edge.source}->${edge.target}`}>
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={stroke}
                strokeWidth="2"
                strokeOpacity="0.65"
                strokeDasharray={edge.status === 'healthy' ? undefined : '5 3'}
                markerEnd="url(#opspulse-arrow)"
              />
              <text x={mx} y={my} textAnchor="middle" fill="#cbd5e1" fontSize="9.5">
                {Math.round(edge.rps)} rps · {edge.latencyMs.toFixed(0)}ms
              </text>
            </g>
          );
        })}

        {Object.entries(NODE_POSITIONS).map(([svcName, pos]) => {
          const node = nodeMap.get(svcName);
          const stroke = node ? statusStroke(node.status) : '#64748b';
          const isSelected = selectedService === svcName;
          return (
            <g
              key={svcName}
              data-testid={`topology-node-${svcName}`}
              style={{ cursor: 'pointer' }}
              onClick={() => onSelectService(svcName)}
            >
              <rect
                x={pos.x - 68}
                y={pos.y - 24}
                width={136}
                height={48}
                rx={9}
                fill={isSelected ? 'rgba(34, 211, 238, 0.16)' : '#0f172a'}
                stroke={isSelected ? accentColor : stroke}
                strokeWidth={isSelected || node?.spiked ? 2.4 : 1.6}
              />
              <circle cx={pos.x - 53} cy={pos.y - 6} r={4.5} fill={stroke} />
              <text x={pos.x - 44} y={pos.y - 2} fill="#f8fafc" fontSize="10.5" fontWeight="700">
                {svcName}
              </text>
              <text x={pos.x - 53} y={pos.y + 13} fill="#94a3b8" fontSize="9.5">
                {node
                  ? `CPU ${node.cpu_usage.toFixed(0)}% · ${node.api_latency.toFixed(0)}ms`
                  : 'waiting…'}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};
