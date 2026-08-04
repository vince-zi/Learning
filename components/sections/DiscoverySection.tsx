'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { AlertCircle, Box, Clock, Network, Sparkles, X } from 'lucide-react';
import { useSessionStore } from '@/store/session-store';
import { ensureUserIdentity } from '@/lib/user-id';
import { KNOWLEDGE_NODES, NODE_CONNECTIONS, getNodeColor, getNodeStatus, type NodeStatus } from '@/lib/learning/english-star-map';
import { KnowledgeGalaxy } from '@/components/visualization/KnowledgeGalaxy';

type DiscoveryRecord = {
  id: string;
  title: string | null;
  summary: string | null;
  tags: string[] | null;
  knowledge_node_id: string | null;
  created_at: string;
}

const statusLabel: Record<NodeStatus, string> = {
  explored: '已有记录',
  next: '推荐下一步',
  locked: '尚未开放',
};

export function DiscoverySection() {
  const [discoveries, setDiscoveries] = useState<DiscoveryRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { activeSection, is3DMode, setIs3DMode, selectedNodeId, setSelectedNodeId } = useSessionStore();

  useEffect(() => {
    if (activeSection !== 'discovery') {
      setIs3DMode(false);
    }
  }, [activeSection, setIs3DMode]);

  useEffect(() => {
    if (activeSection !== 'discovery') return;

    let cancelled = false;
    async function fetchData() {
      setIsLoading(true);
      setError(null);
      try {
        await ensureUserIdentity();
        const res = await fetch('/api/discoveries?limit=80', { credentials: 'same-origin' });
        const payload = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(payload.error || '加载星图失败');
        }
        if (!cancelled) {
          setDiscoveries(payload.discoveries || []);
        }
      } catch (err: any) {
        console.error(err);
        if (!cancelled) {
          setError(err.message || '加载星图失败');
          setDiscoveries([]);
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    fetchData();
    return () => {
      cancelled = true;
    };
  }, [activeSection]);

  const discoveredNodeIds = useMemo(
    () => new Set(discoveries.map(d => d.knowledge_node_id).filter(Boolean) as string[]),
    [discoveries],
  );

  const nodeStatuses = useMemo(() => {
    return Object.fromEntries(KNOWLEDGE_NODES.map(node => [node.id, getNodeStatus(node.id, discoveredNodeIds)])) as Record<string, NodeStatus>;
  }, [discoveredNodeIds]);

  const displayedDiscoveries = selectedNodeId
    ? discoveries.filter(d => d.knowledge_node_id === selectedNodeId)
    : discoveries;

  const selectedNodeLabel = selectedNodeId
    ? KNOWLEDGE_NODES.find(n => n.id === selectedNodeId)?.label
    : null;

  const selectedNodeStatus = selectedNodeId ? nodeStatuses[selectedNodeId] : null;

  return (
    <div className="w-full h-full flex flex-col pt-24 pb-20 px-6 md:px-12 pointer-events-auto overflow-y-auto">
      <div className="max-w-7xl mx-auto w-full flex-1 flex flex-col relative z-10">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between mb-10 gap-6">
          <div>
            <h1 className="text-3xl font-display text-text-primary tracking-wide mb-2 uppercase">星图</h1>
            <p className="text-sm text-text-secondary font-mono tracking-widest uppercase">潜意识知识映射</p>
          </div>

          <div className="flex items-center bg-surface-card/85 backdrop-blur-xl p-1 rounded-full border border-divider shadow-lg">
            <button
              type="button"
              onClick={() => setIs3DMode(false)}
              className={`flex items-center gap-2 px-4 py-2 rounded-full text-xs font-bold tracking-widest transition-colors cursor-pointer ${!is3DMode ? 'bg-surface-ai text-brand-accent' : 'text-text-secondary hover:text-text-primary'}`}
            >
              <Network className="w-4 h-4" />
              2D 概览
            </button>
            <button
              type="button"
              onClick={() => setIs3DMode(true)}
              className={`flex items-center gap-2 px-4 py-2 rounded-full text-xs font-bold tracking-widest transition-colors cursor-pointer ${is3DMode ? 'bg-brand-accent text-[#000000] shadow-[0_0_15px_rgba(0,255,157,0.3)]' : 'text-text-secondary hover:text-text-primary'}`}
            >
              <Box className="w-4 h-4" />
              3D 探索
            </button>
          </div>
        </div>

        {error && (
          <div className="mb-5 flex items-center gap-2 rounded-[8px] border border-red-400/25 bg-red-500/10 px-4 py-3 text-xs text-red-100">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {error}
          </div>
        )}

        <div className="flex-1 relative">
          <AnimatePresence mode="wait">
            {!is3DMode ? (
              <motion.div
                key="2d"
                initial={{ opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.98 }}
                className="w-full h-full min-h-[500px] flex flex-col lg:flex-row gap-6"
              >
                <div className="flex-[2] bg-surface-card/80 backdrop-blur-xl border border-divider rounded-[8px] p-6 md:p-8 relative flex items-center justify-center overflow-hidden min-h-[420px] shadow-2xl">
                  <svg className="absolute inset-0 w-full h-full" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500" preserveAspectRatio="xMidYMid meet">
                    <defs>
                      <filter id="glow-accent" x="-20%" y="-20%" width="140%" height="140%">
                        <feGaussianBlur stdDeviation="5" result="blur" />
                        <feComposite in="SourceGraphic" in2="blur" operator="over" />
                      </filter>
                    </defs>

                    <g strokeWidth="2.5" fill="none">
                      {NODE_CONNECTIONS.map((conn) => {
                        const fromNode = KNOWLEDGE_NODES.find(n => n.id === conn.from);
                        const toNode = KNOWLEDGE_NODES.find(n => n.id === conn.to);
                        if (!fromNode || !toNode) return null;

                        const toStatus = nodeStatuses[conn.to] || 'locked';
                        const color = getNodeColor(toStatus);
                        const opacity = toStatus === 'explored' ? 0.7 : toStatus === 'next' ? 0.5 : 0.25;

                        return (
                          <path
                            key={`${conn.from}-${conn.to}`}
                            d={`M ${fromNode.cx} ${fromNode.cy} C ${fromNode.cx} ${(fromNode.cy + toNode.cy) / 2}, ${toNode.cx} ${(fromNode.cy + toNode.cy) / 2}, ${toNode.cx} ${toNode.cy}`}
                            stroke={color}
                            opacity={opacity}
                            strokeDasharray={toStatus === 'locked' ? '4 4' : undefined}
                            className="transition-all duration-300"
                          />
                        );
                      })}
                    </g>

                    <g>
                      {KNOWLEDGE_NODES.map((node) => {
                        const status = nodeStatuses[node.id] || 'locked';
                        const color = getNodeColor(status);
                        const isSelected = selectedNodeId === node.id;
                        const isInteractive = status !== 'locked';

                        return (
                          <g
                            key={node.id}
                            onClick={() => isInteractive && setSelectedNodeId(isSelected ? null : node.id)}
                            className={isInteractive ? 'cursor-pointer group' : 'cursor-not-allowed'}
                          >
                            {status !== 'locked' && (
                              <circle
                                cx={node.cx}
                                cy={node.cy}
                                r={isSelected ? 16 : 12}
                                fill="none"
                                stroke={color}
                                strokeWidth="1"
                                opacity="0.4"
                                className={status === 'next' ? 'animate-pulse' : 'group-hover:scale-125 transition-transform'}
                              />
                            )}
                            <circle
                              cx={node.cx}
                              cy={node.cy}
                              r={isSelected ? 9 : 7}
                              fill={color}
                              filter={status !== 'locked' ? 'url(#glow-accent)' : undefined}
                              className="transition-all duration-300"
                            />
                            <text
                              x={node.cx}
                              y={node.cy}
                              dy={node.cy > 250 ? 25 : -16}
                              fill={isSelected ? '#00FF9D' : status === 'locked' ? 'var(--color-text-secondary)' : 'var(--color-text-primary)'}
                              fontSize="11"
                              fontWeight={isSelected ? 'bold' : 'normal'}
                              textAnchor="middle"
                              fontFamily="var(--font-display)"
                              className="select-none transition-colors duration-300"
                            >
                              {node.label}
                            </text>
                          </g>
                        );
                      })}
                    </g>
                  </svg>

                  <div className="absolute top-4 left-6 text-[10px] text-text-secondary/70 font-mono uppercase tracking-widest">
                    点击发光节点筛选学习发现
                  </div>

                  <div className="absolute bottom-6 right-6 bg-surface-card/90 backdrop-blur-xl border border-divider p-4 rounded-[8px] flex flex-col gap-2.5 shadow-xl">
                    <LegendDot color="bg-brand-accent shadow-[0_0_8px_rgba(0,255,157,0.6)]" label="已有学习发现" />
                    <LegendDot color="bg-brand-hint shadow-[0_0_8px_rgba(0,229,255,0.6)]" label="推荐下一步" />
                    <LegendDot color="bg-[#444444]" label="尚未开放" muted />
                  </div>
                </div>

                <DiscoveryPanel
                  isLoading={isLoading}
                  totalDiscoveries={discoveries.length}
                  displayedDiscoveries={displayedDiscoveries}
                  selectedNodeId={selectedNodeId}
                  selectedNodeLabel={selectedNodeLabel}
                  selectedNodeStatus={selectedNodeStatus}
                  onClear={() => setSelectedNodeId(null)}
                />
              </motion.div>
            ) : (
              <motion.div
                key="3d"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="w-full h-[min(72vh,680px)] min-h-[520px] relative"
              >
                <KnowledgeGalaxy
                  statuses={nodeStatuses}
                  selectedNodeId={selectedNodeId}
                  onSelectNode={setSelectedNodeId}
                />

                <div className="absolute left-4 top-4 max-w-[280px] rounded-[8px] border border-divider bg-surface-card/85 p-4 backdrop-blur-xl">
                  <h3 className="text-sm font-display mb-2 text-text-primary uppercase tracking-widest">星系漫游</h3>
                  <p className="text-xs text-text-secondary leading-relaxed">
                    拖拽旋转，滚轮缩放，点击发光节点查看对应学习发现。
                  </p>
                  <div className="mt-4 grid grid-cols-2 gap-3">
                    <Metric label="发现" value={isLoading ? '-' : String(discoveries.length)} />
                    <Metric label="节点" value={`${discoveredNodeIds.size}/${KNOWLEDGE_NODES.length}`} />
                  </div>
                </div>

                {selectedNodeId && (
                  <div className="absolute right-4 top-4 max-w-[320px] rounded-[8px] border border-divider bg-surface-card/85 p-4 backdrop-blur-xl">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-xs text-brand-accent font-mono tracking-widest">{statusLabel[selectedNodeStatus || 'locked']}</div>
                        <div className="mt-1 text-base text-text-primary font-display">{selectedNodeLabel}</div>
                      </div>
                      <button type="button" onClick={() => setSelectedNodeId(null)} className="text-text-secondary hover:text-text-primary">
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                    <p className="mt-3 text-xs leading-relaxed text-text-secondary">
                      {displayedDiscoveries.length > 0
                        ? `这里已有 ${displayedDiscoveries.length} 条学习发现。`
                        : '这个节点还没有发现记录，完成相关对话后会自动点亮。'}
                    </p>
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}

function LegendDot({ color, label, muted = false }: { color: string; label: string; muted?: boolean }) {
  return (
    <div className="flex items-center gap-3 text-xs">
      <div className={`w-2.5 h-2.5 rounded-full ${color}`} />
      <span className={`${muted ? 'text-text-secondary' : 'text-text-primary'} font-mono text-[10px]`}>{label}</span>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[10px] text-text-secondary font-mono tracking-widest">{label}</div>
      <div className="text-xl text-brand-accent font-mono">{value}</div>
    </div>
  );
}

function DiscoveryPanel({
  isLoading,
  totalDiscoveries,
  displayedDiscoveries,
  selectedNodeId,
  selectedNodeLabel,
  selectedNodeStatus,
  onClear,
}: {
  isLoading: boolean;
  totalDiscoveries: number;
  displayedDiscoveries: DiscoveryRecord[];
  selectedNodeId: string | null;
  selectedNodeLabel?: string | null;
  selectedNodeStatus: NodeStatus | null;
  onClear: () => void;
}) {
  return (
    <div className="flex-1 flex flex-col gap-4 min-w-[300px]">
      <div className="bg-surface-card/80 backdrop-blur-xl border border-divider rounded-[8px] p-5 shadow-lg">
        <div className="flex flex-col items-center justify-center py-2">
          <div className="w-10 h-10 rounded-full bg-brand-hint/15 border border-brand-hint/30 flex items-center justify-center mb-2">
            <Sparkles className="w-4 h-4 text-brand-hint" />
          </div>
          <span className="text-[10px] text-text-secondary font-mono uppercase tracking-wider mb-0.5">累积学习发现</span>
          <span className="text-3xl font-display font-light text-text-primary">{isLoading ? '-' : totalDiscoveries}</span>
        </div>
      </div>

      <div className="flex-1 bg-surface-card/80 backdrop-blur-xl border border-divider rounded-[8px] p-5 flex flex-col overflow-hidden max-h-[350px] shadow-lg">
        <h3 className="text-xs text-brand-accent font-bold tracking-widest uppercase mb-3 flex items-center justify-between shrink-0 font-mono">
          <span className="flex items-center gap-2">
            <Clock className="w-3.5 h-3.5" />
            {selectedNodeId ? `【${selectedNodeLabel}】解析` : '全部知识解析'}
          </span>
          {selectedNodeId && (
            <button type="button" onClick={onClear} className="text-[10px] text-text-secondary hover:text-brand-accent normal-case underline cursor-pointer">
              显示全部
            </button>
          )}
        </h3>

        {selectedNodeStatus && (
          <div className="mb-3 text-[10px] font-mono tracking-widest text-text-secondary">
            当前状态：{statusLabel[selectedNodeStatus]}
          </div>
        )}

        <div className="flex-1 overflow-y-auto pr-1 space-y-3.5 scrollbar-none">
          {isLoading ? (
            <div className="text-center text-text-secondary/40 py-12 text-xs font-mono">正在同步星图...</div>
          ) : displayedDiscoveries.length === 0 ? (
            <div className="text-center text-text-secondary/40 py-12 text-xs font-mono">
              {selectedNodeId ? '此节点暂无学习发现，继续练习后会自动点亮。' : '暂无学习发现记录，先去对话练习。'}
            </div>
          ) : (
            displayedDiscoveries.map((disc) => (
              <div key={disc.id} className="p-3.5 rounded-[8px] bg-surface-ai/60 border border-divider hover:border-brand-accent/30 transition-colors flex flex-col gap-2">
                <div className="text-xs font-semibold text-text-primary tracking-wide">
                  {disc.title || '探索语法概念'}
                </div>
                <p className="text-[11px] text-text-secondary leading-relaxed bg-surface-card/45 p-2.5 rounded-[8px] border border-divider/50">
                  {disc.summary || '暂无详细分析内容'}
                </p>
                {disc.tags && disc.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-0.5">
                    {disc.tags.map((tag, index) => (
                      <span key={`${disc.id}-${tag}-${index}`} className="text-[9px] font-mono text-brand-accent/80 bg-brand-accent/5 px-2 py-0.5 rounded-full border border-brand-accent/15">
                        #{tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
