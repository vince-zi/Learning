'use client'

// ============================================================
// TodayTaskPanel — 今日学习任务面板
//
// 放在 PracticeSection 欢迎页，告诉用户今天学什么。
// 数据来自 /api/goals（与 GoalProgressPanel 共用）。
// 优先展示缓存数据，后台更新。
// ============================================================

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { BookOpen, Clock, MessageSquare, Play } from 'lucide-react'
import { ensureUserIdentity, getUserId } from '@/lib/user-id'
import { useSessionStore } from '@/store/session-store'
import { writeCache, readCache } from '@/lib/cache/local-cache'
import {
  generateRecommendations,
  buildRecommendationInput,
} from '@/engine/learning/recommendation-engine'
import type { Recommendation } from '@/engine/learning/recommendation-engine'

const CACHE_KEY_TASKS = 'today_tasks_v1';
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes

interface TodayTasks {
  reviewCount: number;
  newNodeLabel: string | null;
  estimatedMinutes: number;
  dueReviews: number;
}

function estimateMinutes(reviewCount: number, hasNewNode: boolean): number {
  // 复习每个表达约 3 分钟，新话题约 5 分钟
  let minutes = reviewCount * 3;
  if (hasNewNode) minutes += 5;
  return Math.max(5, minutes);
}

export function TodayTaskPanel() {
  const [tasks, setTasks] = useState<TodayTasks | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const setActiveSection = useSessionStore(s => s.setActiveSection);
  const bootstrap = useSessionStore(s => s.bootstrap);
  const networkStatus = useSessionStore(s => s.networkStatus);
  const [decisionMessage, setDecisionMessage] = useState<string | null>(null);
  const [decisionBusy, setDecisionBusy] = useState(false);

  const loadedRef = useRef(false);

  // ---- 推荐引擎 ----
  const recommendation: Recommendation | null = useMemo(() => {
    if (!tasks && !bootstrap.loaded) return null;
    if (bootstrap.recommendation) return bootstrap.recommendation;
    const reviewCount = tasks?.reviewCount ?? bootstrap.pendingReviewCount ?? 0;
    const input = buildRecommendationInput({
      isNewUser: bootstrap.totalCompletedSessions === 0 && bootstrap.weakPoints.length === 0,
      hasActiveSession: !!bootstrap.lastSessionId,
      activeSession: bootstrap.lastSessionId
        ? { sessionId: bootstrap.lastSessionId, theme: bootstrap.lastSessionTheme, startedAt: '', messageCount: 0, status: 'in_progress' }
        : null,
      hasActiveGoal: bootstrap.hasActiveGoal,
      totalCompletedSessions: bootstrap.totalCompletedSessions,
      dueReviews: reviewCount > 0
        ? [{ id: 'pending', label: '待复习', masteryLevel: 0 as const, nextReviewAt: null, isDue: true, checkpoint: 'correction' }]
        : [],
    });
    input.weakPoints = bootstrap.weakPoints;
    input.dueReviews = bootstrap.dueReviews;
    const result = generateRecommendations(input);
    return result.primary;
  }, [tasks, bootstrap]);

  const alternatives = bootstrap.recommendation?.alternatives ?? [];

  const recordDecision = useCallback(async (decision: 'accept' | 'adjust' | 'skip', selected: Recommendation | null) => {
    const userId = bootstrap.userId ?? getUserId() ?? await ensureUserIdentity();
    const payload = {
      decision,
      targetSection: selected?.targetSection ?? recommendation?.targetSection ?? 'practice',
      recommendationAction: selected?.action ?? recommendation?.action ?? null,
      recommendationReason: selected?.reason ?? recommendation?.reason ?? null,
      relatedWeakPointIds: selected?.relatedWeakPointIds ?? recommendation?.relatedWeakPointIds ?? [],
      occurredAt: new Date().toISOString(),
    };
    const cacheKey = 'recommendation_decisions';
    const pending = readCache<Array<typeof payload>>(cacheKey, { userId }) ?? [];
    writeCache(cacheKey, [...pending, payload].slice(-20), { userId });
    try {
      setDecisionBusy(true);
      const response = await fetch('/api/goals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ ...payload, type: 'recommendation_decision' }),
      });
      if (!response.ok) throw new Error('decision not saved');
      setDecisionMessage(decision === 'accept' ? '已按建议安排。' : decision === 'adjust' ? '已切换到你的选择。' : '已跳过本次建议，不会影响你的学习记录。');
    } catch {
      setDecisionMessage('选择已保存在本地，联网后可继续同步。');
    } finally {
      setDecisionBusy(false);
    }
  }, [bootstrap.userId, recommendation]);

  const load = useCallback(async () => {
    // 1. Try cache first
    const userId = bootstrap.userId ?? getUserId();
    const cached = readCache<TodayTasks>(CACHE_KEY_TASKS, { userId });
    if (cached) {
      setTasks(cached);
      setLoading(false);
    }

    // 2. Try bootstrap data (already loaded in ClientLayout)
    if (!cached && bootstrap.loaded) {
      const fromBootstrap: TodayTasks = {
        reviewCount: bootstrap.pendingReviewCount,
        newNodeLabel: bootstrap.pendingNode?.label ?? null,
        estimatedMinutes: estimateMinutes(bootstrap.pendingReviewCount, !!bootstrap.pendingNode),
        dueReviews: bootstrap.pendingReviewCount,
      };
      setTasks(fromBootstrap);
      setLoading(false);
    }

    // 3. Fetch fresh from server
    try {
      const res = await fetch('/api/goals', { credentials: 'same-origin' });
      if (!res.ok) throw new Error('加载失败');
      const data = await res.json();

      const reviewCount = data.pendingReviewCount ?? 0;
      const newNodeLabel = data.pendingNode?.label ?? null;
      const fresh: TodayTasks = {
        reviewCount,
        newNodeLabel,
        estimatedMinutes: estimateMinutes(reviewCount, !!newNodeLabel),
        dueReviews: data.dueReviews ?? 0,
      };

      setTasks(fresh);
      setError(null);
      writeCache(CACHE_KEY_TASKS, fresh, { ttl: CACHE_TTL, userId });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : '加载失败';
      // Only show error if we have no data at all
      if (!tasks && !cached) {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  }, [bootstrap.loaded, bootstrap.userId, bootstrap.pendingReviewCount, bootstrap.pendingNode, tasks]);

  useEffect(() => {
    if (!loadedRef.current) {
      loadedRef.current = true;
      load();
    }
  }, [load]);

  const handleStartLearning = () => {
    // Priority: recommendation engine → review > practice
    if (recommendation) {
      void recordDecision('accept', recommendation);
      setActiveSection(recommendation.targetSection);
    } else if (tasks && tasks.reviewCount > 0) {
      setActiveSection('review');
    } else {
      setActiveSection('practice');
    }
  };

  const handleAdjust = () => {
    const alternative = alternatives[0];
    if (!alternative) return;
    void recordDecision('adjust', alternative);
    setActiveSection(alternative.targetSection);
  };

  const handleSkip = () => {
    void recordDecision('skip', recommendation);
  };

  // Loading skeleton
  if (loading && !tasks) {
    return (
      <div className="w-full max-w-xs mx-auto">
        <div className="bg-[#0D0D0D] border border-[#1A1A1A] rounded-2xl p-4 animate-pulse">
          <div className="h-4 w-24 bg-[#1A1A1A] rounded mb-3" />
          <div className="space-y-2">
            <div className="h-10 bg-[#1A1A1A] rounded-xl" />
            <div className="h-10 bg-[#1A1A1A] rounded-xl" />
          </div>
        </div>
      </div>
    )
  }

  // Error with retry
  if (error && !tasks) {
    return (
      <div className="w-full max-w-xs mx-auto text-center py-2">
        <p className="text-[11px] text-text-secondary/50 mb-2">{error}</p>
        <button
          onClick={load}
          className="text-[10px] font-mono text-brand-accent hover:text-brand-accent/80 cursor-pointer"
        >
          重新加载
        </button>
      </div>
    )
  }

  if (!tasks) return null;

  const hasTasks = tasks.reviewCount > 0 || tasks.newNodeLabel;

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
      className="w-full max-w-xs mx-auto"
    >
      <div className="bg-[#0D0D0D] border border-[#1A1A1A] rounded-2xl p-4 text-left">
        {/* Header */}
        <div className="flex items-center justify-between mb-3">
          <span className="text-xs font-mono tracking-widest text-text-primary/80 uppercase">
            今日任务
          </span>
          <span className="flex items-center gap-1 text-[10px] font-mono text-text-secondary/60">
            <Clock className="w-3 h-3" />
            ~{tasks.estimatedMinutes} 分钟
          </span>
        </div>

        {/* Task items */}
        <div className="space-y-2 mb-4">
          {tasks.reviewCount > 0 && (
            <div className="flex items-center gap-2.5 bg-[#0A0A0A] border border-[#141414] rounded-xl px-3 py-2.5">
              <BookOpen className="w-4 h-4 text-[#00E5FF] shrink-0" />
              <div className="min-w-0 flex-1">
                <span className="text-xs text-text-primary">
                  待复习 · <span className="text-[#00E5FF] font-semibold">{tasks.reviewCount}</span> 个表达
                </span>
                {tasks.dueReviews > 0 && tasks.dueReviews !== tasks.reviewCount && (
                  <span className="text-[10px] text-text-secondary/50 ml-1">
                    ({tasks.dueReviews} 个已到期)
                  </span>
                )}
              </div>
            </div>
          )}
          {tasks.newNodeLabel && (
            <div className="flex items-center gap-2.5 bg-[#0A0A0A] border border-[#141414] rounded-xl px-3 py-2.5">
              <MessageSquare className="w-4 h-4 text-brand-accent shrink-0" />
              <div className="min-w-0 flex-1">
                <span className="text-xs text-text-primary">
                  新话题 · <span className="text-brand-accent font-semibold">{tasks.newNodeLabel}</span>
                </span>
              </div>
            </div>
          )}
          {!hasTasks && (
            <div className="flex items-center gap-2.5 bg-[#0A0A0A] border border-[#141414] rounded-xl px-3 py-2.5">
              <MessageSquare className="w-4 h-4 text-brand-accent shrink-0" />
              <span className="text-xs text-text-primary">随便聊聊，保持语感</span>
            </div>
          )}
        </div>

        {/* Network status indicator */}
        {networkStatus === 'offline' && (
          <p className="text-[9px] text-[#C9A15D] mb-2 text-center">
            ⚠️ 当前离线，学习记录将在联网后同步
          </p>
        )}

        {/* Recommendation reason (from engine) */}
        {recommendation && (
          <div className="mb-3 px-1">
            <p className="text-[10px] text-text-secondary/50 leading-relaxed">
              💡 {recommendation.reason}
            </p>
          </div>
        )}

        {decisionMessage && (
          <p className="mb-2 text-[10px] text-brand-accent/80 text-center">{decisionMessage}</p>
        )}

        <div className="flex gap-2 mb-2">
          {alternatives.length > 0 && (
            <button
              onClick={handleAdjust}
              disabled={decisionBusy}
              className="flex-1 rounded-lg border border-[#2A2A2A] px-2 py-2 text-[10px] text-text-secondary hover:text-text-primary cursor-pointer disabled:opacity-50"
            >
              换个内容
            </button>
          )}
          {recommendation && (
            <button
              onClick={handleSkip}
              disabled={decisionBusy}
              className="flex-1 rounded-lg border border-[#2A2A2A] px-2 py-2 text-[10px] text-text-secondary hover:text-text-primary cursor-pointer disabled:opacity-50"
            >
              跳过建议
            </button>
          )}
        </div>

        {/* Start button */}
        <button
          onClick={handleStartLearning}
          className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-brand-accent text-[#000000] text-sm font-semibold tracking-wide rounded-xl hover:scale-[1.01] active:scale-[0.99] transition-transform cursor-pointer"
        >
          <Play className="w-4 h-4" />
          开始今日学习
        </button>
      </div>
    </motion.div>
  );
}
