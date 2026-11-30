import { useCallback, useEffect, useRef, useState } from 'react';
import {
  LiveClusterSnapshot,
  LiveFeedEntry,
  LiveServiceNode,
  LiveTickMessage,
  LiveTopologyEdge,
} from '../types';

export type WsConnectionState =
  | 'connecting'
  | 'connected'
  | 'paused'
  | 'reconnecting'
  | 'disconnected'
  | 'error';

interface UseOpsPulseWsArgs {
  wsUrl: string;
  serviceFilter: string;
  intervalMs: number;
  autoConnect: boolean;
  maxFeedItems: number;
}

export function useOpsPulseWebSocket({
  wsUrl,
  serviceFilter,
  intervalMs,
  autoConnect,
  maxFeedItems,
}: UseOpsPulseWsArgs) {
  const [status, setStatus] = useState<WsConnectionState>(autoConnect ? 'connecting' : 'paused');
  const [paused, setPaused] = useState(!autoConnect);
  const [tickCount, setTickCount] = useState(0);
  const [lastTimestamp, setLastTimestamp] = useState<string | null>(null);
  const [cluster, setCluster] = useState<LiveClusterSnapshot | null>(null);
  const [services, setServices] = useState<LiveServiceNode[]>([]);
  const [edges, setEdges] = useState<LiveTopologyEdge[]>([]);
  const [cpuHistory, setCpuHistory] = useState<number[]>([]);
  const [latencyHistory, setLatencyHistory] = useState<number[]>([]);
  const [feed, setFeed] = useState<LiveFeedEntry[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [reconnectNonce, setReconnectNonce] = useState(0);

  const socketRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const pushFeed = useCallback(
    (severity: LiveFeedEntry['severity'], message: string, timestamp?: string) => {
      const entry: LiveFeedEntry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: timestamp || new Date().toISOString(),
        severity,
        message,
      };
      setFeed((prev) => [entry, ...prev].slice(0, maxFeedItems));
    },
    [maxFeedItems]
  );

  useEffect(() => {
    if (paused) {
      if (socketRef.current) {
        socketRef.current.close();
        socketRef.current = null;
      }
      return;
    }

    if (typeof WebSocket === 'undefined') {
      return;
    }

    let disposed = false;

    const separator = wsUrl.includes('?') ? '&' : '?';
    const fullUrl = `${wsUrl}${separator}service=${encodeURIComponent(serviceFilter || 'all')}&intervalMs=${Math.max(250, Math.min(10000, intervalMs || 1000))}`;

    let ws: WebSocket;
    try {
      ws = new WebSocket(fullUrl);
      socketRef.current = ws;
    } catch {
      return;
    }

    ws.onopen = () => {
      if (disposed) {
        return;
      }
      setStatus('connected');
      setErrorMsg(null);
      pushFeed('info', `Connected live WebSocket stream (${fullUrl})`);
    };

    ws.onmessage = (event: MessageEvent) => {
      if (disposed) {
        return;
      }
      try {
        const msg = JSON.parse(String(event.data)) as LiveTickMessage | { type: string; service?: string; timestamp?: string };
        if (msg.type === 'telemetry_tick') {
          const tick = msg as LiveTickMessage;
          setStatus('connected');
          setTickCount((c) => c + 1);
          setLastTimestamp(tick.timestamp);
          setCluster(tick.cluster);
          setServices(tick.services);
          setEdges(tick.topologyEdges);
          setCpuHistory((prev) => [...prev, tick.cluster.cpu_usage].slice(-60));
          setLatencyHistory((prev) => [...prev, tick.cluster.api_latency].slice(-60));
          if (tick.alert) {
            pushFeed(tick.alert.severity === 'critical' ? 'critical' : 'warning', tick.alert.message, tick.timestamp);
          }
        } else if (msg.type === 'spike_injected') {
          pushFeed('critical', `Chaos spike injected on ${msg.service ?? 'inference-worker'}`, msg.timestamp);
        } else if (msg.type === 'spikes_cleared') {
          pushFeed('info', 'All active chaos spikes cleared', msg.timestamp);
        }
      } catch {
        // Ignore malformed frame
      }
    };

    ws.onerror = () => {
      if (disposed) {
        return;
      }
      setStatus('error');
      setErrorMsg(`WebSocket connection error (${wsUrl})`);
    };

    ws.onclose = () => {
      if (disposed) {
        return;
      }
      setStatus('reconnecting');
      reconnectTimerRef.current = setTimeout(() => {
        if (!disposed) {
          setReconnectNonce((n) => n + 1);
        }
      }, 2500);
    };

    return () => {
      disposed = true;
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
      }
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close();
      }
      socketRef.current = null;
    };
  }, [wsUrl, serviceFilter, intervalMs, paused, reconnectNonce, pushFeed]);

  const togglePause = useCallback(() => {
    setPaused((prev) => {
      const next = !prev;
      setStatus(next ? 'paused' : 'connecting');
      setErrorMsg(null);
      return next;
    });
  }, []);

  const reconnect = useCallback(() => {
    setPaused(false);
    setStatus('connecting');
    setErrorMsg(null);
    setReconnectNonce((n) => n + 1);
  }, []);

  const injectSpike = useCallback((service = 'inference-worker', metric = 'all') => {
    const ws = socketRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    ws.send(JSON.stringify({ type: 'inject_spike', service, metric, durationMs: 15000 }));
    return true;
  }, []);

  const clearSpikes = useCallback(() => {
    const ws = socketRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    ws.send(JSON.stringify({ type: 'clear_spikes' }));
    return true;
  }, []);

  return {
    status,
    paused,
    tickCount,
    lastTimestamp,
    cluster,
    services,
    edges,
    cpuHistory,
    latencyHistory,
    feed,
    errorMsg,
    togglePause,
    reconnect,
    injectSpike,
    clearSpikes,
  };
}
