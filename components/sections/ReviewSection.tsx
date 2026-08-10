'use client';
import { useState, useEffect, useCallback } from "react";
import { ChevronRight, Flame, BookOpen, Target, ChevronDown, ChevronUp, Sparkles } from "lucide-react";
import { supabase } from '@/lib/db/supabase-client';
import { englishKnowledgeGraph } from '@/core/knowledge-graph/english-graph';
import { useSessionStore } from '@/store/session-store';
import { getUserId } from '@/lib/user-id';
import { getReviewChallenge } from '@/lib/review/challenges';
import { getReviewCheckpoint, isReviewDue } from '@/lib/review/state';
import {
  getReviewGrowthStage,
  getReviewGrowthStageCopy,
  type ReviewGrowthStage,
} from '@/lib/review/growth-evidence';
import { isEligibleLearningEvidence } from '@/lib/learning/error-quality';

const tokens = {
  surfaceCard: "#0D0D0D",
  textPrimary: "#FFFFFF",
  textSecondary: "#AAAAAA",
  gold: "#00FF9D",
  goldSoft: "#00FF9D22",
  teal: "#00E5FF",
  tealSoft: "#00E5FF22",
  coral: "#FF3366",
  coralSoft: "#FF336622",
  divider: "#1A1A1A",
};

function getScenarioDisplayText(scenario: string | null): string | null {
  if (!scenario) return null;
  const pipeIndex = scenario.lastIndexOf('|');
  if (pipeIndex === -1) return scenario;
  return scenario.slice(0, pipeIndex).trim();
}

const fontImport = `
  @import url('https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;9..144,500;9..144,600&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap');
`;

function getFriendlyErrorName(type: string): string {
  const names: Record<string, string> = {
    'grammar-tense': '时间表达',
    'grammar-article': '冠词使用',
    'grammar-preposition': '介词搭配',
    'grammar-word-order': '语序结构',
    'grammar-agreement': '主谓一致',
    'vocabulary-choice': '词汇搭配',
    'expression-chinglish': '表达习惯',
    'expression-incomplete': '句子完整度',
    '时态 / 助动词': '时态 / 助动词',
    '介词搭配': '介词搭配',
    '时态错误': '时间表达',
    '冠词错误': '冠词搭配',
    '中式英语': '表达习惯',
  };
  return names[type] || type || '语法';
}

function getFriendlySeverity(severity: string): string {
  const map: Record<string, string> = {
    'minor': 'A2',
    'moderate': 'B1',
    'major': 'B2',
  };
  return map[severity?.toLowerCase()] || severity?.toUpperCase() || 'B1';
}

function buildFocusGroups(records: any[]) {
  const categoryColorMap: Record<string, string> = {
    "介词搭配": tokens.teal,
    "代词": tokens.teal,
    "时态错误": tokens.coral,
    "时态 / 助动词": tokens.coral,
    "冠词错误": tokens.gold,
    "中式英语": tokens.teal,
    "语法": tokens.teal,
  };
  const pending = records.filter((r) => r.growthStage !== 'transferred');
  const grouped: Record<string, { name: string; count: number; color: string }> = {};
  pending.forEach((r) => {
    const key = r.category;
    if (!grouped[key]) {
      grouped[key] = { name: key, count: 0, color: categoryColorMap[key] || tokens.teal };
    }
    grouped[key].count += 1;
  });
  return Object.values(grouped).sort((a, b) => b.count - a.count);
}

function ErrorCard({ record, onReplay }: { record: any, onReplay: (record: any) => void }) {
  const growthStage = (record.growthStage || getReviewGrowthStage(record)) as ReviewGrowthStage;
  const stageCopy = getReviewGrowthStageCopy(growthStage);
  const [isExpanded, setIsExpanded] = useState(false);
  const isTransferred = growthStage === 'transferred';
  const isWaitingForRetention = growthStage === 'consolidating' && !record.isDue;
  const stageColor = isTransferred || growthStage === 'consolidating'
    ? tokens.gold
    : growthStage === 'transfer_ready'
      ? tokens.teal
      : tokens.textSecondary;
  const replayLabel = growthStage === 'internalizing'
    ? '在对话中再遇见'
    : growthStage === 'consolidating'
      ? record.isDue
        ? '进行稳固确认'
        : `${record.nextReviewLabel}稳固确认`
      : '换个场景再用';

  return (
    <div
      style={{
        background: tokens.surfaceCard,
        borderRadius: 12,
        padding: "14px 16px",
        marginBottom: 10,
        border: `1px solid ${tokens.divider}`,
        opacity: isTransferred ? 0.82 : 1,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 8 }}>
        <div style={{ display: "flex", gap: 6 }}>
          <span
            style={{
              fontFamily: "'JetBrains Mono', monospace",
              fontSize: 10,
              padding: "2px 7px",
              borderRadius: 5,
              background: "#ffffff10",
              color: tokens.textSecondary,
            }}
          >
            {record.category}
          </span>
          <span
            style={{
              fontFamily: "'JetBrains Mono', monospace",
              fontSize: 10,
              padding: "2px 7px",
              borderRadius: 5,
              background: isTransferred ? `${tokens.gold}20` : tokens.goldSoft,
              color: tokens.gold,
            }}
          >
            {record.cefrLevel}
          </span>
        </div>
        <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 10, color: tokens.textSecondary }}>
          {record.date}
        </span>
      </div>

      <div style={{ fontSize: 11, color: tokens.textSecondary, marginBottom: 4 }}>
        更自然的表达
      </div>
      <div style={{ fontSize: 14, color: isTransferred ? tokens.gold : tokens.teal, fontWeight: '600', marginBottom: 12 }}>
        {record.fixed}
      </div>

      {isExpanded && (
        <div style={{
          marginBottom: 12,
          padding: "10px 12px",
          background: "#ffffff04",
          borderRadius: 8,
          borderLeft: `2px solid ${stageColor}`,
          display: "flex",
          flexDirection: "column",
          gap: 8,
          animation: "slideUp 0.2s ease"
        }}>
          <div>
            <div style={{ fontSize: 11, color: tokens.textSecondary, marginBottom: 2 }}>当时写下</div>
            <div style={{ fontSize: 13, color: tokens.textSecondary }}>{record.original}</div>
          </div>
          {record.explanation && (
            <div>
              <div style={{ fontSize: 11, color: tokens.textSecondary, marginBottom: 2 }}>表达提示</div>
              <div style={{ fontSize: 12, color: tokens.textSecondary, lineHeight: 1.55 }}>{record.explanation}</div>
            </div>
          )}
          {record.reviewScenario && (
            <div>
              <div style={{ fontSize: 11, color: tokens.textSecondary, marginBottom: 2 }}>最近的场景线索</div>
              <div style={{ fontSize: 13, color: tokens.teal, lineHeight: 1.4 }}>
                {getScenarioDisplayText(record.reviewScenario)}
              </div>
            </div>
          )}
          <div style={{ fontSize: 11, color: tokens.textSecondary, lineHeight: 1.5 }}>
            已记录 {record.masteryLevel || 0} 次成长证据
            {!isTransferred ? ` · ${record.isDue ? '现在适合再次遇见' : record.nextReviewLabel}` : ''}
          </div>
        </div>
      )}

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
          <span style={{ fontSize: 11, color: stageColor, fontFamily: "'JetBrains Mono', monospace", whiteSpace: 'nowrap' }}>
            ● {stageCopy.label}
          </span>
          <button
            onClick={() => setIsExpanded(!isExpanded)}
            aria-expanded={isExpanded}
            style={{
              background: "transparent",
              border: "none",
              color: tokens.textSecondary,
              cursor: "pointer",
              padding: "2px 4px",
              display: "flex",
              alignItems: "center",
              gap: 2,
              fontSize: 11,
              fontFamily: "Inter, sans-serif",
              whiteSpace: 'nowrap',
            }}
          >
            {isExpanded ? "收起证据" : "查看证据"}
            {isExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
          </button>
        </div>
        {!isTransferred && (
          <button
            onClick={() => onReplay(record)}
            disabled={isWaitingForRetention}
            title={isWaitingForRetention ? '间隔复习时间到后即可进行稳固确认' : undefined}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 4,
              background: tokens.goldSoft,
              border: `1px solid ${tokens.gold}44`,
              borderRadius: 20,
              padding: "6px 12px",
              color: tokens.gold,
              fontSize: 11,
              fontFamily: "Inter, sans-serif",
              fontWeight: 600,
              cursor: isWaitingForRetention ? "not-allowed" : "pointer",
              opacity: isWaitingForRetention ? 0.55 : 1,
              transition: "all 0.2s ease",
            }}
          >
            {replayLabel} <ChevronRight size={13} />
          </button>
        )}
      </div>
    </div>
  );
}

export function ReviewSection() {
  const { activeSection, setActiveSection } = useSessionStore();
  const [tab, setTab] = useState("all");
  const [records, setRecords] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [fetchError, setFetchError] = useState(false);

  const startReplay = useCallback((record: any) => {
    const state = useSessionStore.getState();
    state.setActiveReviewTarget({
      id: record.id,
      originalText: record.original,
      correctedText: record.fixed || record.original,
      category: record.category || '地道表达',
    });
    state.setMessages([]);
    state.setActiveChatSessionId(null);
    state.setActiveSection('practice');
  }, []);

  const handleStartFocusTraining = (categoryName: string) => {
    const match = records.find(record => record.category === categoryName && record.growthStage !== 'transferred');
    if (match) startReplay(match);
  };

  const fetchRecords = useCallback(async (options?: { silent?: boolean }) => {
    const silent = options?.silent ?? false;
    if (!silent) setIsLoading(true);
    setFetchError(false);
    try {
      const userId = getUserId();
      const { data, error: fetchErr } = await supabase.from('error_records').select('*').eq('user_id', userId).order('created_at', { ascending: false });
      if (fetchErr) throw fetchErr;
      if (data) {
      // batch-fetch sessions to get context (topic names / theme)
      // 历史数据保持不变；界面只展示有实质语言差异、且有可用参考表达的记录。
      const displayableData = data.filter(item => (
        isEligibleLearningEvidence(item.original_text || '', item.corrected_text)
      ));
      const sessionIds = [...new Set(displayableData.map(d => d.session_id).filter(Boolean))] as string[];
      let sessionMap: Record<string, any> = {};
      if (sessionIds.length > 0) {
        const { data: sessions } = await supabase.from('learning_sessions').select('id, theme, current_knowledge_node_id').in('id', sessionIds);
        if (sessions) {
          sessionMap = Object.fromEntries(sessions.map(s => [s.id, s]));
        }
      }

      const mapped = displayableData.map(d => {
        const checkpoint = getReviewCheckpoint(d);
        const growthStage = getReviewGrowthStage(d);
        const now = new Date();
        const nextReviewDate = d.next_review_at ? new Date(d.next_review_at) : null;
        const isDue = isReviewDue(d, now);
        const nextDiffMs = nextReviewDate ? nextReviewDate.getTime() - now.getTime() : 0;
        const nextReviewLabel = !nextReviewDate || isDue
          ? '现在可练'
          : nextDiffMs < 24 * 60 * 60 * 1000
            ? `${Math.max(1, Math.ceil(nextDiffMs / (1000 * 60 * 60)))} 小时后`
            : `${Math.ceil(nextDiffMs / (1000 * 60 * 60 * 24))} 天后`;
        const diffTime = Math.abs(now.getTime() - new Date(d.created_at).getTime());
        const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
        const dateStr = diffDays === 0 ? '今天' : diffDays === 1 ? '昨天' : `${diffDays} 天前`;

        // build dialogue context from session data
        let dialogueContext = '';
        const sess = d.session_id ? sessionMap[d.session_id] : null;
        if (sess) {
          const nodeId = sess.current_knowledge_node_id;
          const nodeName = nodeId ? englishKnowledgeGraph.nodes.get(nodeId)?.name : '';
          dialogueContext = nodeName
            ? `你在「${nodeName}」中留下的表达 · ${dateStr}`
            : `${dateStr}对话里留下的表达`;
        } else {
          dialogueContext = dateStr ? `${dateStr}对话里留下的表达` : '';
        }

        return {
          id: d.id,
          original: d.original_text,
          fixed: d.corrected_text,
          correctedText: d.corrected_text || d.original_text,
          errorType: d.error_type || 'expression-chinglish',
          category: getFriendlyErrorName(d.error_type || 'grammar'),
          cefrLevel: getFriendlySeverity(d.severity),
          explanation: d.explanation || null,
          reviewScenario: d.review_scenario || null,
          reviewChallenge: getReviewChallenge({ review_challenge: d.review_challenge, review_scenario: d.review_scenario }),
          reviewCheckpoint: checkpoint,
          growthStage,
          masteryLevel: typeof d.mastery_level === 'number' ? d.mastery_level : 0,
          nextReviewAt: d.next_review_at || null,
          isDue,
          nextReviewLabel,
          date: dateStr,
          createdAt: d.created_at,
          dialogueContext,
          regressedAt: d.regressed_at || null,
        };
      });
      
      // 错句去重：选择一个真实代表记录，不再把其它记录的 stage 套到当前 id 上。
      const normalizeText = (text: string) => {
        return text.toLowerCase().trim().replace(/[.,!?，。！？]/g, '');
      };

      const representativeMap = new Map<string, typeof mapped[number]>();
      const shouldPrefer = (candidate: typeof mapped[number], current: typeof mapped[number]) => {
        if (candidate.growthStage !== 'transferred' && current.growthStage === 'transferred') return true;
        if (candidate.growthStage === 'transferred' && current.growthStage !== 'transferred') return false;
        if (candidate.isDue && !current.isDue) return true;
        if (!candidate.isDue && current.isDue) return false;
        const candidateNext = candidate.nextReviewAt ? new Date(candidate.nextReviewAt).getTime() : 0;
        const currentNext = current.nextReviewAt ? new Date(current.nextReviewAt).getTime() : 0;
        if (candidateNext !== currentNext) return candidateNext < currentNext;
        return new Date(candidate.createdAt).getTime() > new Date(current.createdAt).getTime();
      };

      mapped.forEach(item => {
        const norm = normalizeText(item.original);
        const current = representativeMap.get(norm);
        if (!current || shouldPrefer(item, current)) representativeMap.set(norm, item);
      });

      const deduplicated = Array.from(representativeMap.values());

      // 对去重后的卡片排序：到期可练置顶，未到期养成中其次，已有迁移证据的置底。
      const sorted = deduplicated.sort((a, b) => {
        if (a.growthStage === 'transferred' && b.growthStage !== 'transferred') return 1;
        if (a.growthStage !== 'transferred' && b.growthStage === 'transferred') return -1;
        if (a.isDue && !b.isDue) return -1;
        if (!a.isDue && b.isDue) return 1;
        return 0; // 保持原有创建时间降序
      });
      
        setRecords(sorted);
      }
    } catch (err) {
      console.error('fetchRecords error:', err);
      setFetchError(true);
    } finally {
      if (!silent) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeSection !== 'review') return;

    fetchRecords();

    const refreshIfVisible = () => {
      if (document.visibilityState === 'visible') {
        void fetchRecords({ silent: true });
      }
    };
    const refreshOnFocus = () => {
      void fetchRecords({ silent: true });
    };
    const intervalId = window.setInterval(refreshIfVisible, 60 * 1000);

    document.addEventListener('visibilitychange', refreshIfVisible);
    window.addEventListener('focus', refreshOnFocus);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', refreshIfVisible);
      window.removeEventListener('focus', refreshOnFocus);
    };
  }, [activeSection, fetchRecords]);

  const pendingCount = records.filter((r) => r.growthStage !== 'transferred').length;
  const transferredCount = records.filter((r) => r.growthStage === 'transferred').length;
  const recommendedRecord = records.find(record => record.growthStage !== 'transferred' && record.isDue)
    || records.find(record => record.growthStage !== 'transferred')
    || null;
  const recommendationReason = recommendedRecord
    ? recommendedRecord.growthStage === 'consolidating'
      ? recommendedRecord.isDue
        ? '已经完成迁移，并经过了足够间隔；现在适合做一次轻量确认，验证是否真正稳固。'
        : `已经完成新场景迁移，系统会在 ${recommendedRecord.nextReviewLabel}开放稳固确认。`
      : recommendedRecord.growthStage === 'transfer_ready'
      ? '已经有稳定的独立表达证据，适合换一个真实场景看看能否自然迁移。'
      : recommendedRecord.growthStage === 'independent'
        ? '你已经独立用出过一次；再次自然遇见，比机械重复更容易形成长期记忆。'
        : '这条表达到了适合再次遇见的时间，AI 会把它放进一段正常对话。'
    : '';

  const focusGroups = buildFocusGroups(records);

  return (
    <div className="w-full h-full flex flex-col justify-center pt-24 pb-20 px-6 md:px-12 pointer-events-auto">
      <style>{fontImport}</style>
      <style>{`
        @keyframes slideUp { from { transform: translateY(24px); opacity: 0; } to { transform: translateY(0); opacity: 1; } }
        @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.4; } }
        * { box-sizing: border-box; }
        textarea::placeholder { color: #666; opacity: 1; }
      `}</style>
      
      <div className="max-w-2xl mx-auto w-full h-full flex flex-col relative overflow-hidden">
        {/* header */}
        <div style={{ padding: "0 0 10px" }}>
          <h1 style={{ fontFamily: "'Fraunces', serif", fontSize: 24, color: tokens.textPrimary, marginBottom: 18, fontWeight: 500 }}>
            表达足迹
          </h1>

          {recommendedRecord && (
            <div style={{
              marginBottom: 14,
              padding: "14px 16px",
              borderRadius: 14,
              border: `1px solid ${tokens.gold}40`,
              background: tokens.goldSoft,
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: tokens.gold, fontSize: 11, fontFamily: "'JetBrains Mono', monospace", marginBottom: 8 }}>
                <Sparkles size={14} />
                AI 学习建议 · 你可以自由选择
              </div>
              <div style={{ color: tokens.textPrimary, fontSize: 14, fontWeight: 600, marginBottom: 5 }}>
                下一次，让「{recommendedRecord.fixed}」在对话里自然出现
              </div>
              <div style={{ color: tokens.textSecondary, fontSize: 12, lineHeight: 1.6, marginBottom: 12 }}>
                {recommendationReason}
              </div>
              <button
                type="button"
                onClick={() => startReplay(recommendedRecord)}
                disabled={recommendedRecord.growthStage === 'consolidating' && !recommendedRecord.isDue}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  padding: '7px 13px',
                  borderRadius: 20,
                  border: `1px solid ${tokens.gold}55`,
                  background: tokens.gold,
                  color: '#101010',
                  fontSize: 11,
                  fontWeight: 700,
                  cursor: recommendedRecord.growthStage === 'consolidating' && !recommendedRecord.isDue ? 'not-allowed' : 'pointer',
                  opacity: recommendedRecord.growthStage === 'consolidating' && !recommendedRecord.isDue ? 0.55 : 1,
                }}
              >
                {recommendedRecord.growthStage === 'consolidating' && !recommendedRecord.isDue
                  ? `${recommendedRecord.nextReviewLabel}开放`
                  : '接受这次建议'} <ChevronRight size={13} />
              </button>
            </div>
          )}

          {records.length > 0 && (
            <details style={{ marginBottom: 16, background: tokens.surfaceCard, border: `1px solid ${tokens.divider}`, borderRadius: 12 }}>
              <summary style={{ padding: '11px 14px', color: tokens.textSecondary, fontSize: 11, fontFamily: "'JetBrains Mono', monospace", cursor: 'pointer' }}>
                查看成长概览
              </summary>
              <div style={{ display: "flex", gap: 10, padding: '0 12px 12px' }}>
                <div style={{ flex: 1, background: '#ffffff04', borderRadius: 10, padding: "10px 12px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 5, marginBottom: 5 }}>
                    <BookOpen size={14} color={tokens.teal} />
                    <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 10, color: tokens.textSecondary }}>仍在内化</span>
                  </div>
                  <div style={{ fontSize: 20, fontFamily: "'Fraunces', serif", color: tokens.textPrimary }}>{pendingCount}</div>
                </div>
                <div style={{ flex: 1, background: '#ffffff04', borderRadius: 10, padding: "10px 12px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 5, marginBottom: 5 }}>
                    <Flame size={14} color={tokens.gold} />
                    <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 10, color: tokens.textSecondary }}>已稳固掌握</span>
                  </div>
                  <div style={{ fontSize: 20, fontFamily: "'Fraunces', serif", color: tokens.textPrimary }}>{transferredCount}</div>
                </div>
              </div>
            </details>
          )}

          {/* tabs */}
          <div style={{ display: "flex", gap: 4, background: tokens.surfaceCard, border: `1px solid ${tokens.divider}`, borderRadius: 10, padding: 4, marginBottom: 16 }}>
            {[
              { key: "all", label: "全部足迹" },
              { key: "focus", label: "按类型练习" },
            ].map((t) => (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                style={{
                  flex: 1,
                  padding: "8px 0",
                  borderRadius: 7,
                  border: "none",
                  background: tab === t.key ? tokens.gold : "transparent",
                  color: tab === t.key ? "#181410" : tokens.textSecondary,
                  fontFamily: "Inter, sans-serif",
                  fontWeight: 600,
                  fontSize: 13,
                  cursor: "pointer",
                }}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* content */}
        <div className="flex-1 overflow-y-auto pr-2 pb-8 scrollbar-none">
          {isLoading ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {[1, 2, 3].map((i) => (
                <div key={i} style={{
                  background: tokens.surfaceCard,
                  borderRadius: 12,
                  padding: "14px 16px",
                  border: `1px solid ${tokens.divider}`,
                  animation: "pulse 1.5s ease-in-out infinite",
                }}>
                  <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
                    <div style={{ width: 48, height: 16, background: "#ffffff10", borderRadius: 4 }} />
                    <div style={{ width: 24, height: 16, background: "#ffffff10", borderRadius: 4 }} />
                  </div>
                  <div style={{ width: "70%", height: 14, background: "#ffffff08", borderRadius: 4, marginBottom: 6 }} />
                  <div style={{ width: "50%", height: 12, background: "#ffffff08", borderRadius: 4 }} />
                </div>
              ))}
            </div>
          ) : fetchError ? (
            <div style={{ textAlign: 'center', color: tokens.textSecondary, marginTop: 40, fontSize: 14 }}>
              <div style={{ marginBottom: 16 }}>加载失败，请检查网络后重试</div>
              <button
                onClick={() => fetchRecords()}
                style={{
                  padding: "10px 24px",
                  borderRadius: 8,
                  border: "none",
                  background: tokens.gold,
                  color: "#181410",
                  fontSize: 13,
                  fontWeight: 600,
                  fontFamily: "Inter, sans-serif",
                  cursor: "pointer",
                }}
              >
                重新加载
              </button>
            </div>
          ) : tab === "all" ? (
            records.length > 0 ? (
              <>
                {/* 最近再次出现的表达：温和提示，不把回访描述成退步。 */}
                {records.some(r => r.regressedAt) && (
                  <div style={{ marginBottom: 20 }}>
                    <div style={{
                      padding: "14px 16px",
                      borderRadius: 12,
                      border: "1px solid rgba(201,161,93,0.35)",
                      background: "rgba(201,161,93,0.07)",
                      marginBottom: 12,
                    }}>
                      <div style={{ fontSize: 13, fontWeight: 700, color: tokens.gold, marginBottom: 4 }}>
                        这个表达最近又出现了
                      </div>
                      <div style={{ fontSize: 12, color: tokens.textSecondary, lineHeight: 1.6 }}>
                        这不是退步。语言习惯本来就会反复，换一个轻松场景再用一次就好。
                      </div>
                    </div>
                    {records.filter(r => r.regressedAt).map((r) => (
                      <ErrorCard key={r.id} record={r} onReplay={startReplay} />
                    ))}
                  </div>
                )}
                {/* 其它待内化表达 */}
                {records.filter(r => !r.regressedAt).map((r) => (
                  <ErrorCard key={r.id} record={r} onReplay={startReplay} />
                ))}
              </>
            ) : (
              <div style={{ textAlign: 'center', color: tokens.textSecondary, marginTop: 40, fontSize: 14 }}>
                <div style={{ marginBottom: 16 }}>这里还没有表达足迹。多聊几次，系统会把值得再次遇见的表达留在这里。</div>
                <button
                  onClick={() => setActiveSection('practice')}
                  style={{
                    padding: "10px 24px",
                    borderRadius: 8,
                    border: "1px solid rgba(255,255,255,0.15)",
                    background: "transparent",
                    color: tokens.textPrimary,
                    fontSize: 13,
                    fontWeight: 600,
                    fontFamily: "Inter, sans-serif",
                    cursor: "pointer",
                  }}
                >
                  去练习
                </button>
              </div>
            )
          ) : (
            focusGroups.length > 0 ? (
              focusGroups.map((g, i) => (
                <div
                  key={i}
                  style={{
                    background: tokens.surfaceCard,
                    borderRadius: 12,
                    padding: "16px",
                    marginBottom: 10,
                    border: `1px solid ${tokens.divider}`,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                    <div
                      style={{
                        width: 38,
                        height: 38,
                        borderRadius: 10,
                        background: g.color + "22",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Target size={18} color={g.color} />
                    </div>
                    <div>
                      <div style={{ fontSize: 15, color: tokens.textPrimary, fontWeight: 600, marginBottom: 2 }}>{g.name}</div>
                      <div style={{ fontSize: 12, color: tokens.textSecondary, fontFamily: "'JetBrains Mono', monospace" }}>
                        {g.count} 个表达可以换场景再遇见
                      </div>
                    </div>
                  </div>
                  <button
                    onClick={() => handleStartFocusTraining(g.name)}
                    style={{
                      padding: "8px 16px",
                      borderRadius: 8,
                      border: "none",
                      background: tokens.gold,
                      color: "#181410",
                      fontSize: 13,
                      fontWeight: 600,
                      fontFamily: "Inter, sans-serif",
                      cursor: "pointer",
                    }}
                  >
                    选择这个场景
                  </button>
                </div>
              ))
            ) : (
              <div style={{ textAlign: 'center', color: tokens.textSecondary, marginTop: 40, fontSize: 14 }}>
                <div style={{ marginBottom: 16 }}>暂时没有需要按类型练习的表达。</div>
                <button
                  onClick={() => setActiveSection('practice')}
                  style={{
                    padding: "10px 24px",
                    borderRadius: 8,
                    border: "1px solid rgba(255,255,255,0.15)",
                    background: "transparent",
                    color: tokens.textPrimary,
                    fontSize: 13,
                    fontWeight: 600,
                    fontFamily: "Inter, sans-serif",
                    cursor: "pointer",
                  }}
                >
                  去练习
                </button>
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
}
