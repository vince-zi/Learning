'use client';
import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Target, Activity, Zap, Clipboard, Check, Sparkles, AlertCircle, MessageSquare, Send, ChevronDown, KeyRound, UserRound, Unlock, BookOpen, ChevronRight } from 'lucide-react';
import { supabase } from '@/lib/db/supabase-client';
import { useSessionStore } from '@/store/session-store';
import { getUserId, setUserId, ensureUserIdentity } from '@/lib/user-id';
import { v4 as uuidv4 } from 'uuid';
import { HUB_VERSION } from '@/lib/app-version';
import { GoalProgressPanel } from '@/components/goal/GoalProgressPanel';
import { decideNextAction } from '@/engine/goal/next-action';
import type { NextAction } from '@/engine/goal/next-action';

function getFriendlyErrorName(type: string): string {
  const names: Record<string, string> = {
    'grammar-tense': '动词时态',
    'grammar-article': '冠词使用',
    'grammar-preposition': '介词搭配',
    'grammar-word-order': '语序结构',
    'grammar-agreement': '主谓一致',
    'vocabulary-choice': '词汇搭配',
    'expression-chinglish': '地道英语表达',
    'expression-incomplete': '句子完整性',
    '时态 / 助动词': '时态与助动词',
    '介词搭配': '介词搭配',
    '时态错误': '时态错误',
    '冠词错误': '冠词错误',
    '中式英语': '中式英语',
  };
  return names[type] || type || '语法表达';
}

function formatUpdatedAt(value?: string | null): string {
  if (!value) return '等待样本';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '等待样本';
  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getLatestTimestamp(values: Array<string | null | undefined>): string | null {
  const times = values
    .map(value => value ? new Date(value).getTime() : 0)
    .filter(time => Number.isFinite(time) && time > 0);
  if (times.length === 0) return null;
  return new Date(Math.max(...times)).toISOString();
}

export function ProfileSection() {
  const { activeSection, setActiveSection } = useSessionStore();
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<any>(null);
  const [grammarPoints, setGrammarPoints] = useState<string[]>([]);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedbackText, setFeedbackText] = useState('');
  const [feedbackSubmitting, setFeedbackSubmitting] = useState(false);
  const [feedbackDone, setFeedbackDone] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [profileLoadError, setProfileLoadError] = useState<string | null>(null);
  const [sampleStats, setSampleStats] = useState({ sessionCount: 0, errorCount: 0 });
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);
  const [nextAction, setNextAction] = useState<NextAction | null>(null);

  // 同步账号相关的状态
  const [currentUserId, setCurrentUserId] = useState<string>('');
  const [username, setUsername] = useState<string | null>(null);
  const [syncUsername, setSyncUsername] = useState('');
  const [syncPasscode, setSyncPasscode] = useState('');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncLoading, setSyncLoading] = useState(false);

  useEffect(() => {
    if (activeSection !== 'profile') return;

    let mounted = true;
    const loadProfileData = async () => {
      setLoading(true);
      setProfileLoadError(null);
      try {
        const userId = getUserId() || '';
        if (mounted) {
          setCurrentUserId(userId);
        }

        // 0. 查询该用户的昵称（确认是否已绑定用户名）
        const { data: userData } = await supabase
          .from('users')
          .select('nickname')
          .eq('id', userId)
          .maybeSingle();

        if (mounted) {
          setUsername(userData?.nickname || null);
        }
        
        // 1. 获取 profile
        const { data: profileData } = await supabase
          .from('english_learner_profiles')
          .select('*')
          .eq('user_id', userId)
          .maybeSingle();

        // 2. 获取 sessions 统计专注天数
        const { data: sessionsData, count: sessionCountExact } = await supabase
          .from('learning_sessions')
          .select('created_at', { count: 'exact' })
          .eq('user_id', userId)
          .order('created_at', { ascending: false })
          .limit(100);

        // 3. 获取过去 7 天的 error_records 统计语法点
        const oneWeekAgo = new Date();
        oneWeekAgo.setDate(oneWeekAgo.getDate() - 7);
        const { data: weekErrors } = await supabase
          .from('error_records')
          .select('error_type, created_at')
          .eq('user_id', userId)
          .gte('created_at', oneWeekAgo.toISOString())
          .order('created_at', { ascending: false })
          .limit(30);

        const { count: totalErrorCount } = await supabase
          .from('error_records')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', userId);

        let pointsList: string[] = [];
        let allErrors: Array<{ error_type: string; created_at?: string | null }> = [];
        if (mounted) {
          if (weekErrors && weekErrors.length > 0) {
            pointsList = Array.from(new Set(weekErrors.map(e => getFriendlyErrorName(e.error_type))));
          } else {
            // 兜底：所有历史错误
            const { data: historicalErrors } = await supabase
              .from('error_records')
              .select('error_type, created_at')
              .eq('user_id', userId)
              .order('created_at', { ascending: false })
              .limit(30);
            allErrors = historicalErrors || [];
            if (allErrors && allErrors.length > 0) {
              pointsList = Array.from(new Set(allErrors.map(e => getFriendlyErrorName(e.error_type))));
            }
          }
          setGrammarPoints(pointsList);
        }

        // 4. 获取未解决的错误以作为薄弱环节兜底
        let weaknessesList = profileData?.weaknesses || [];
        let activeErrors: Array<{ error_type: string; created_at?: string | null }> = [];
        if (weaknessesList.length === 0) {
          const { data: activeErrorRows } = await supabase
            .from('error_records')
            .select('error_type, created_at')
            .eq('user_id', userId)
            .eq('noted_by_user', false)
            .order('created_at', { ascending: false })
            .limit(50);
          activeErrors = activeErrorRows || [];
          
          if (activeErrors && activeErrors.length > 0) {
            const counts: Record<string, number> = {};
            activeErrors.forEach(e => {
              counts[e.error_type] = (counts[e.error_type] || 0) + 1;
            });
            weaknessesList = Object.entries(counts)
              .sort((a, b) => b[1] - a[1])
              .slice(0, 2)
              .map(([type]) => `建议可以多在对话中重组「${getFriendlyErrorName(type)}」表达`);
          } else {
            weaknessesList = ['还没有足够样本判断稳定薄弱点，先完成几轮自然对话。'];
          }
        }

        // 5. 获取优势兜底
        let strengthsList = profileData?.strengths || [];
        let solvedErrors: Array<{ error_type: string; created_at?: string | null }> = [];
        if (strengthsList.length === 0) {
          const { data: solvedErrorRows } = await supabase
            .from('error_records')
            .select('error_type, created_at')
            .eq('user_id', userId)
            .eq('noted_by_user', true)
            .order('created_at', { ascending: false })
            .limit(30);
          solvedErrors = solvedErrorRows || [];
          if (solvedErrors && solvedErrors.length > 0) {
            const solvedTypes = Array.from(new Set(solvedErrors.map(e => getFriendlyErrorName(e.error_type))));
            strengthsList = solvedTypes.slice(0, 2).map(type => `已自然化用「${type}」的地道表达`);
          } else {
            strengthsList = ['样本积累中，系统会在更多对话后识别你的稳定强项。'];
          }
        }

        if (mounted) {
          const sessionCount = sessionCountExact ?? sessionsData?.length ?? 0;
          const errorCount = totalErrorCount ?? 0;
          const learningState = profileData?.learning_state && typeof profileData.learning_state === 'object'
            ? profileData.learning_state as Record<string, unknown>
            : {};
          const evidenceSampleCount = typeof learningState.evidenceSampleCount === 'number'
            ? learningState.evidenceSampleCount
            : 0;
          const evidenceConfidence = learningState.evidenceConfidence === 'medium'
            || learningState.evidenceConfidence === 'low'
            || learningState.evidenceConfidence === 'insufficient'
            ? learningState.evidenceConfidence
            : 'insufficient';
          const hasObservedVocabulary = learningState.vocabularyMetric === 'observed_unique_words_v1';
          const hasEnoughSamples = evidenceSampleCount >= 3 && evidenceConfidence !== 'insufficient';
          const score = (key: string) => typeof learningState[key] === 'number'
            ? Math.round(Math.min(1, Math.max(0, learningState[key] as number)) * 100)
            : null;

          // 整理最终的 profile
          setProfile({
            cefr_level: hasEnoughSamples ? profileData?.cefr_level : null,
            known_vocabulary_size: hasObservedVocabulary
              ? Number(learningState.observedVocabularySize ?? profileData?.known_vocabulary_size ?? 0)
              : null,
            strengths: strengthsList,
            weaknesses: weaknessesList,
            hasEnoughSamples,
            evidenceSampleCount,
            evidenceConfidence,
            totalWordsObserved: typeof learningState.evidenceTotalWords === 'number'
              ? learningState.evidenceTotalWords
              : 0,
            scores: {
              fluency: score('recentFluency'),
              accuracy: score('recentAccuracy'),
              complexity: score('recentComplexity'),
            },
          });

          setGrammarPoints(pointsList.length > 0 ? pointsList : ['样本积累中']);
          setSampleStats({ sessionCount, errorCount });
          setLastUpdatedAt(getLatestTimestamp([
            profileData?.updated_at,
            sessionsData?.[0]?.created_at,
            weekErrors?.[0]?.created_at,
            allErrors[0]?.created_at,
            activeErrors[0]?.created_at,
            solvedErrors[0]?.created_at,
          ]));
          setLoading(false);
        }

        // 6. 目标系统状态 → 下一步行动决策（需求3：committed_task > pending_review > pending_node）
        try {
          await ensureUserIdentity();
          const goalsRes = await fetch('/api/goals');
          if (goalsRes.ok && mounted) {
            const goals = await goalsRes.json();
            setNextAction(decideNextAction({
              committedTask: null, // 接口预留：专项训练功能上线后传入用户自选任务
              pendingReviewCount: goals.pendingReviewCount ?? 0,
              pendingNode: goals.pendingNode ?? null,
            }));
          }
        } catch (err) {
          console.error('Failed to load goal state for next action:', err);
        }
      } catch (err) {
        console.error('Error fetching profile data:', err);
        if (mounted) {
          setProfile({
            cefr_level: null,
            known_vocabulary_size: null,
            strengths: ['画像数据暂时没有加载成功。'],
            weaknesses: ['请稍后重试，或先继续完成一轮对话。'],
            hasEnoughSamples: false,
            evidenceSampleCount: 0,
            evidenceConfidence: 'insufficient',
            totalWordsObserved: 0,
            scores: { fluency: null, accuracy: null, complexity: null },
          });
          setGrammarPoints(['加载失败']);
          setSampleStats({ sessionCount: 0, errorCount: 0 });
          setLastUpdatedAt(null);
          setProfileLoadError('画像数据暂时没有加载成功');
          setLoading(false);
        }
      }
    };

    loadProfileData();
    return () => { mounted = false; };
  }, [activeSection, currentUserId]);

  const cefr = typeof profile?.cefr_level === 'string' ? profile.cefr_level : null;
  const fluencyScore = typeof profile?.scores?.fluency === 'number' ? profile.scores.fluency : null;
  const grammarScore = typeof profile?.scores?.accuracy === 'number' ? profile.scores.accuracy : null;
  const complexityScore = typeof profile?.scores?.complexity === 'number' ? profile.scores.complexity : null;
  const vocabSize = typeof profile?.known_vocabulary_size === 'number'
    ? profile.known_vocabulary_size
    : null;

  const formatVocabularySize = (size: number) => {
    if (size >= 1000) {
      return (size / 1000).toFixed(1) + 'k';
    }
    return size.toString();
  };

  const hasEnoughSamples = Boolean(profile?.hasEnoughSamples);
  const primaryFocus = hasEnoughSamples
    ? (grammarPoints.find(point => point !== '样本积累中') || '自然对话表达')
    : '完成至少 3 轮英语对话并结算';

  const generateReportText = () => {
    if (!profile) return '';
    const pointsStr = grammarPoints.join('、');
    const weaknessesStr = profile.weaknesses.map((w: string, i: number) => `  ${i + 1}. ${w}`).join('\n');
    if (!hasEnoughSamples) {
      return `这是我的英语口语练习起点。旧版推算数据已隐藏，请先积累一轮可核验的对话样本：

- 当前状态：证据积累中
- 建议方式：先用轻松日常话题聊天，不要急着纠错
- 下一步目标：至少完成 3 轮、25 个英文词并结算，再总结我的常见表达习惯`;
    }

    const confidenceLabels: Record<string, string> = { medium: '中', low: '低', insufficient: '不足' };
    
    return `这是我的英语口语表现与探索记录，接下来请根据这个跟我练习口语：

- CEFR 初步估计：${profile.cefr_level}（置信度：${confidenceLabels[profile.evidenceConfidence] || '低'}）
- 最近会话已观察词汇：${profile.known_vocabulary_size} 个去重词（不是总词汇量）
- 最近会话语言样本：${profile.totalWordsObserved} 词 / ${profile.evidenceSampleCount} 轮回答
- 画像样本：${sampleStats.sessionCount} 次对话 / ${sampleStats.errorCount} 条表达记录
- 最近更新：${formatUpdatedAt(lastUpdatedAt)}
- 本周化用表达点：${pointsStr}
- 建议重组的表达习惯：
${weaknessesStr}
- 下一步练习重点：请围绕「${primaryFocus}」设计 3 个短对话问题，每次只纠正一个最关键表达。`;
  };

  const handleCopy = async () => {
    const text = generateReportText();
    setCopyError(null);
    try {
      if (!navigator.clipboard) {
        throw new Error('Clipboard API unavailable');
      }
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopyError('复制失败，可以长按预览文本手动复制');
    }
  };

  const handleSync = async () => {
    const trimmedUsername = syncUsername.trim();
    const trimmedPasscode = syncPasscode.trim();
    if (!trimmedUsername || !trimmedPasscode) {
      setSyncError('用户名和暗号不能为空');
      return;
    }
    if (trimmedUsername.length < 2 || trimmedPasscode.length < 2) {
      setSyncError('用户名和暗号长度不能少于 2 个字符');
      return;
    }
    setSyncLoading(true);
    setSyncError(null);
    try {
      const res = await fetch('/api/users/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: trimmedUsername,
          passcode: trimmedPasscode,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || data.error || '同步失败');
      }
      
      // 保存至本地 localStorage
      setUserId(data.userId);
      
      // 重置客户端 Zustand session 状态以清空历史会话
      useSessionStore.getState().resetSession();
      
      // 更新 React 状态触发本页重载数据
      setCurrentUserId(data.userId);
      setSyncUsername('');
      setSyncPasscode('');
    } catch (err: any) {
      setSyncError(err.message || '连接服务器失败，请检查网络。');
    } finally {
      setSyncLoading(false);
    }
  };

  const handleLogout = () => {
    const newAnonId = `anon_${uuidv4()}`;
    setUserId(newAnonId);
    useSessionStore.getState().resetSession();
    setCurrentUserId(newAnonId);
  };

  const handleFeedbackSubmit = async () => {
    if (!feedbackText.trim() || feedbackSubmitting) return;
    setFeedbackSubmitting(true);
    setFeedbackError(null);
    try {
      const userId = getUserId() || 'anonymous';
      const res = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: userId, message: feedbackText.trim(), page: 'profile' }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || '提交失败');
      }
      setFeedbackDone(true);
      setFeedbackText('');
      setTimeout(() => {
        setFeedbackDone(false);
        setFeedbackOpen(false);
      }, 3000);
    } catch (err: any) {
      setFeedbackError(err.message || '提交失败，请稍后重试');
    } finally {
      setFeedbackSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="w-full h-full flex flex-col justify-center items-center pointer-events-none text-[#FFFFFF]">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#00FF9D]" />
        <span className="mt-4 text-xs font-mono tracking-widest text-[#888888]">LACING DYNAMICS...</span>
      </div>
    );
  }

  return (
    <div className="w-full h-full flex flex-col justify-start pt-14 md:justify-center md:pt-0 p-4 sm:p-6 md:p-12 pointer-events-auto overflow-y-auto text-[#FFFFFF]">
      <div className="max-w-7xl mx-auto w-full flex flex-col md:flex-row items-stretch gap-6 md:gap-12">
        
        {/* 左侧：能力评估 */}
        <motion.div 
          initial={{ opacity: 0, scale: 0.95 }}
          whileInView={{ opacity: 1, scale: 1 }}
          viewport={{ once: false, amount: 0.3 }}
          className="w-full md:w-1/3 flex flex-col"
        >
          <div className="bg-[#0D0D0D] border border-[#1A1A1A] rounded-3xl p-5 md:p-8 shadow-sm flex-1 flex flex-col justify-between">
            <div>
              <h2 className="text-xl md:text-3xl font-display uppercase tracking-wider mb-1 md:mb-2 text-[#FFFFFF]">我的语言画像</h2>
              <p className="text-[10px] md:text-sm text-[#888888] font-mono tracking-widest uppercase mb-4 md:mb-8">表达直觉</p>
              <div className="mb-4 md:mb-6 rounded-2xl border border-[#1A1A1A] bg-[#060606] px-3 py-2">
                <div className="flex items-center justify-between gap-3 text-[10px] font-mono">
                  <span className={hasEnoughSamples ? 'text-[#00FF9D]' : 'text-[#FFB020]'}>
                    {hasEnoughSamples ? '画像已有证据' : '画像待积累'}
                  </span>
                  <span className="text-[#555555]">更新 {formatUpdatedAt(lastUpdatedAt)}</span>
                </div>
                {profileLoadError && (
                  <p className="mt-1 text-[10px] leading-normal text-[#FF3366]">{profileLoadError}</p>
                )}
              </div>
              
              <div className="space-y-4 md:space-y-6">
                <div>
                  <div className="flex justify-between text-xs mb-2">
                    <span className="text-[#888888] uppercase tracking-wider">表达流利度</span>
                    <span className="font-mono text-[#00E5FF]">{fluencyScore === null ? '—' : `${fluencyScore}%`}</span>
                  </div>
                  <div className="w-full h-1 bg-[#0A0A0A] rounded-full overflow-hidden">
                    <motion.div 
                      initial={{ width: 0 }} 
                      whileInView={{ width: `${fluencyScore ?? 0}%` }}
                      transition={{ duration: 1, delay: 0.2 }} 
                      className="h-full bg-[#00E5FF]" 
                    />
                  </div>
                </div>
                
                <div>
                  <div className="flex justify-between text-xs mb-2">
                    <span className="text-[#888888] uppercase tracking-wider">语法句法</span>
                    <span className="font-mono text-[#00FF9D]">{grammarScore === null ? '—' : `${grammarScore}%`}</span>
                  </div>
                  <div className="w-full h-1 bg-[#0A0A0A] rounded-full overflow-hidden">
                    <motion.div 
                      initial={{ width: 0 }} 
                      whileInView={{ width: `${grammarScore ?? 0}%` }}
                      transition={{ duration: 1, delay: 0.4 }} 
                      className="h-full bg-[#00FF9D]" 
                    />
                  </div>
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-2">
                    <span className="text-[#888888] uppercase tracking-wider">表达复杂度</span>
                    <span className="font-mono text-[#FFFFFF]">{complexityScore === null ? '—' : `${complexityScore}%`}</span>
                  </div>
                  <div className="w-full h-1 bg-[#0A0A0A] rounded-full overflow-hidden">
                    <motion.div 
                      initial={{ width: 0 }} 
                      whileInView={{ width: `${complexityScore ?? 0}%` }}
                      transition={{ duration: 1, delay: 0.6 }} 
                      className="h-full bg-[#FFFFFF]" 
                    />
                  </div>
                </div>
              </div>

              {profile?.strengths && profile.strengths.length > 0 && (
                <div className="mt-5 pt-4 md:mt-8 md:pt-6 border-t border-[#1A1A1A]">
                  <h4 className="text-[10px] font-mono tracking-widest text-[#00FF9D] uppercase mb-2 md:mb-3">流光星域 / Flowing Patterns</h4>
                  <ul className="space-y-2 text-xs text-[#888888] font-normal leading-relaxed">
                    {profile.strengths.slice(0, 3).map((s: string, idx: number) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="text-[#00FF9D] font-bold mt-0.5">•</span>
                        <span>{s}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {profile?.weaknesses && profile.weaknesses.length > 0 && (
                <div className="mt-4 pt-4 border-t border-[#1A1A1A]">
                  <h4 className="text-[10px] font-mono tracking-widest text-[#FF3366] uppercase mb-2 md:mb-3">成长星宿 / Growing Patterns</h4>
                  <ul className="space-y-2 text-xs text-[#888888] font-normal leading-relaxed">
                    {profile.weaknesses.slice(0, 3).map((w: string, idx: number) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="text-[#FF3366] font-bold mt-0.5">•</span>
                        <span>{w}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <div className="mt-5 pt-4 md:mt-8 md:pt-6 border-t border-[#1A1A1A] space-y-3 md:space-y-4">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-[#888888] mt-0.5 flex-shrink-0" />
                <p className="text-[10px] md:text-[11px] leading-normal text-[#666666]">
                  星盘轨迹基于你的每一次真实对话实时流转。多和 AI 朋友聊聊天，星图会愈发清晰。
                </p>
              </div>
              <div className="text-[9px] font-mono tracking-widest text-[#444444]">
                Hub v{HUB_VERSION}
              </div>

              {username ? (
                // 已同步账号状态
                <div className="bg-[#0A0A0A] border border-[#00FF9D]/20 rounded-2xl p-4 space-y-3 relative overflow-hidden">
                  <div className="absolute top-0 right-0 w-12 h-12 bg-[#00FF9D]/5 rounded-bl-full flex items-center justify-center pointer-events-none">
                    <Zap className="w-3 h-3 text-[#00FF9D]" />
                  </div>
                  <div className="flex items-center gap-2">
                    <UserRound className="w-3.5 h-3.5 text-[#00FF9D]" />
                    <span className="text-xs font-mono font-bold text-[#FFFFFF]">同步账号: {username}</span>
                  </div>
                  <div className="flex items-center gap-2 text-[10px] text-[#666666] font-mono">
                    <KeyRound className="w-3.5 h-3.5 text-[#444444]" />
                    <span>同步暗号仅用于 MVP 测试</span>
                  </div>
                  <button
                    onClick={handleLogout}
                    className="w-full bg-[#141414] hover:bg-[#1A1A1A] border border-[#222222] text-[#888888] hover:text-[#FFFFFF] rounded-xl py-2 text-xs font-mono transition-colors duration-200"
                  >
                    退出同步 / 切换账号
                  </button>
                </div>
              ) : (
                // 未同步账号状态 (绑定表单)
                <div className="bg-[#060606] border border-[#141414] rounded-2xl p-4 space-y-3">
                  <span className="text-[10px] font-mono tracking-widest text-[#888888] uppercase block">多端同步测试进度</span>
                  
                  <div className="space-y-2">
                    <div className="relative">
                      <UserRound className="absolute left-3 top-2.5 w-3.5 h-3.5 text-[#444444]" />
                      <input
                        type="text"
                        value={syncUsername}
                        onChange={(e) => {
                          setSyncUsername(e.target.value.replace(/[^a-zA-Z0-9_-]/g, ''));
                          setSyncError(null);
                        }}
                        placeholder="输入测试用户名"
                        className="w-full bg-[#0D0D0D] border border-[#1A1A1A] focus:border-[#00E5FF]/40 rounded-xl pl-9 pr-3 py-2 text-xs font-mono text-[#FFFFFF] placeholder:text-[#444444] focus:outline-none transition-colors duration-200"
                      />
                    </div>
                    
                    <div className="relative">
                      <KeyRound className="absolute left-3 top-2.5 w-3.5 h-3.5 text-[#444444]" />
                      <input
                        type="password"
                        autoComplete="new-password"
                        value={syncPasscode}
                        onChange={(e) => {
                          setSyncPasscode(e.target.value.replace(/[^a-zA-Z0-9_-]/g, ''));
                          setSyncError(null);
                        }}
                        placeholder="输入同步暗号 (无则自动注册)"
                        className="w-full bg-[#0D0D0D] border border-[#1A1A1A] focus:border-[#00E5FF]/40 rounded-xl pl-9 pr-3 py-2 text-xs font-mono text-[#FFFFFF] placeholder:text-[#444444] focus:outline-none transition-colors duration-200"
                      />
                    </div>
                  </div>

                  {syncError && (
                    <p className="text-[10px] text-[#FF3366] font-mono leading-normal">{syncError}</p>
                  )}

                  <button
                    onClick={handleSync}
                    disabled={syncLoading}
                    className="w-full bg-[#00E5FF]/10 border border-[#00E5FF]/30 hover:bg-[#00E5FF]/20 text-[#00E5FF] disabled:bg-[#111] disabled:border-transparent disabled:text-[#444] rounded-xl py-2.5 text-xs font-mono font-bold transition-all duration-200"
                  >
                    {syncLoading ? '正在核对并同步...' : '保存并同步'}
                  </button>

                  <p className="text-[9px] text-[#444444] leading-normal font-sans">
                    提示：这是 MVP 同步暗号，请不要使用常用密码。在手机和其他电脑输入同一组用户名与暗号，即可同步词汇、错题和星图。
                  </p>
                </div>
              )}
            </div>
          </div>
        </motion.div>

        {/* 右侧：统计卡片 + 学习画像报告卡片 */}
        <div className="w-full md:w-2/3 flex flex-col gap-6">

          {/* 目标周期面板 */}
          <GoalProgressPanel />

          {/* 统计网格卡片（打卡天数已按需求移除，不做连续打卡展示） */}
          <div className="grid grid-cols-2 gap-3 md:gap-4">
            <motion.div
              initial={{ opacity: 0, y: 15 }}
              whileInView={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.3 }}
              className="bg-[#0D0D0D] border border-[#1A1A1A] p-4 md:p-6 rounded-3xl flex flex-col items-center justify-center text-center shadow-sm"
            >
              <Activity className="w-6 h-6 text-[#00FF9D] mb-3" />
              <span className="text-2xl font-mono mb-1 text-[#FFFFFF] font-bold">{vocabSize === null ? '—' : formatVocabularySize(vocabSize)}</span>
              <span className="text-[10px] font-mono tracking-widest text-[#888888] uppercase">最近会话观察词</span>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 15 }}
              whileInView={{ opacity: 1, y: 0 }} 
              transition={{ delay: 0.4 }} 
              className="bg-[#0A0A0A] border border-[#00FF9D]/30 p-4 md:p-6 rounded-3xl flex flex-col items-center justify-center text-center shadow-sm relative overflow-hidden"
            >
              <div className="absolute inset-0 bg-[#00FF9D]/5" />
              <Zap className="w-6 h-6 text-[#00FF9D] mb-3 relative z-10" />
              <span className="text-2xl font-mono mb-1 text-[#FFFFFF] font-bold relative z-10">{cefr || '待测'}</span>
              <span className="text-[10px] font-mono tracking-widest text-[#00FF9D] relative z-10 uppercase">CEFR 初步估计</span>
            </motion.div>
          </div>

          {/* 学习进度入口卡片 — 系统替你决定"下一步练什么" */}
          <motion.div
            initial={{ opacity: 0, y: 15 }}
            whileInView={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.45 }}
            onClick={() => setActiveSection(nextAction?.section ?? 'practice')}
            className="bg-[#0D0D0D] border border-[#1A1A1A] hover:border-[#00FF9D]/30 p-6 rounded-3xl flex items-center justify-between shadow-sm cursor-pointer group transition-all duration-300 pointer-events-auto"
          >
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-2xl bg-[#00FF9D]/10 flex items-center justify-center group-hover:scale-110 transition-transform duration-300">
                {nextAction?.section === 'review' ? (
                  <BookOpen className="w-6 h-6 text-[#00FF9D]" />
                ) : (
                  <MessageSquare className="w-6 h-6 text-[#00FF9D]" />
                )}
              </div>
              <div>
                <h3 className="text-base font-semibold text-[#FFFFFF] group-hover:text-[#00FF9D] transition-colors">下一步练什么</h3>
                <p className="text-xs text-[#888888] mt-1">
                  {nextAction ? `${nextAction.title} — ${nextAction.subtitle}` : primaryFocus}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="hidden sm:inline text-[10px] font-mono text-[#666666] group-hover:text-[#00FF9D] transition-colors">
                {nextAction?.cta ?? '开始积累样本'}
              </span>
              <ChevronRight className="w-5 h-5 text-[#666666] group-hover:text-[#00FF9D] group-hover:translate-x-1 transition-all" />
            </div>
          </motion.div>

          {/* 学习画像报告大卡片 */}
          <motion.div 
            initial={{ opacity: 0, y: 20 }} 
            whileInView={{ opacity: 1, y: 0 }} 
            transition={{ delay: 0.5 }}
            className="bg-[#0D0D0D] border border-[#1A1A1A] p-6 md:p-8 rounded-3xl flex flex-col shadow-sm relative overflow-hidden flex-1"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
              <div>
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#00FF9D]" />
                  <h3 className="text-lg font-display text-[#FFFFFF]">智能学习画像报告</h3>
                </div>
                <p className="text-xs text-[#888888] mt-1">一键复制并作为口语助手（如豆包）的定制化练习开场白</p>
              </div>
              
              <button
                onClick={handleCopy}
                className={`relative flex items-center justify-center gap-2 px-5 py-2.5 rounded-full text-xs font-mono font-bold tracking-wider transition-all duration-300 pointer-events-auto border ${
                  copied 
                    ? 'bg-[#00FF9D]/10 border-[#00FF9D] text-[#00FF9D] scale-[0.98]' 
                    : 'bg-[#FFFFFF] border-transparent text-[#000000] hover:bg-transparent hover:border-[#1A1A1A] hover:text-[#FFFFFF]'
                }`}
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    已复制到剪贴板
                  </>
                ) : (
                  <>
                    <Clipboard className="w-3.5 h-3.5" />
                    复制画像报告
                  </>
                )}
              </button>
              {copyError && (
                <p className="text-[10px] text-[#FF3366] font-mono">{copyError}</p>
              )}
            </div>

            {/* 报告文本预览框 */}
            <div className="bg-[#060606] border border-[#141414] rounded-2xl p-5 font-mono text-xs leading-relaxed text-[#A0A0A0] flex-1 whitespace-pre-wrap select-all relative group">
              <div className="absolute top-3 right-3 text-[10px] text-[#444444] group-hover:text-[#888888] transition-colors uppercase font-mono pointer-events-none">
                PREVIEW
              </div>
              {generateReportText()}
            </div>
            
            <div className="mt-4 flex items-center gap-2">
              <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#00FF9D] animate-pulse" />
              <span className="text-[10px] font-mono text-[#666666]">
                建议将此段文本发送至对话机器人，引导其根据你的真实水平定制对话演练。
              </span>
            </div>
          </motion.div>

          {/* 用户建议提交面板 */}
          <motion.div
            initial={{ opacity: 0, y: 15 }}
            whileInView={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.6 }}
          >
            <button
              onClick={() => setFeedbackOpen(!feedbackOpen)}
              className="w-full flex items-center justify-between px-5 py-3.5 rounded-2xl bg-[#0D0D0D] border border-[#1A1A1A] hover:border-[#333333] transition-all duration-300 group"
            >
              <div className="flex items-center gap-2.5">
                <MessageSquare className="w-4 h-4 text-[#00E5FF]" />
                <span className="text-sm text-[#CCCCCC] font-medium">有建议想说？</span>
              </div>
              <ChevronDown className={`w-4 h-4 text-[#666666] transition-transform duration-300 ${feedbackOpen ? 'rotate-180' : ''}`} />
            </button>

            {feedbackOpen && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="mt-2 bg-[#0A0A0A] border border-[#1A1A1A] rounded-2xl p-5 overflow-hidden"
              >
                {feedbackDone ? (
                  <div className="flex flex-col items-center gap-3 py-4">
                    <div className="w-10 h-10 rounded-full bg-[#00FF9D]/10 border border-[#00FF9D]/30 flex items-center justify-center">
                      <Check className="w-5 h-5 text-[#00FF9D]" />
                    </div>
                    <span className="text-sm text-[#00FF9D] font-medium">感谢你的建议！</span>
                    <span className="text-xs text-[#666666]">我们会认真阅读每一条反馈</span>
                  </div>
                ) : (
                  <>
                    <textarea
                      value={feedbackText}
                      onChange={(e) => setFeedbackText(e.target.value.slice(0, 500))}
                      placeholder="告诉我们你的想法、建议或遇到的问题..."
                      rows={3}
                      className="w-full bg-[#060606] border border-[#1A1A1A] rounded-xl p-3 text-sm text-[#CCCCCC] placeholder:text-[#444444] focus:outline-none focus:border-[#00E5FF]/40 resize-none font-sans transition-colors duration-200"
                    />
                    <div className="flex items-center justify-between mt-3">
                      <span className="text-[10px] text-[#444444] font-mono">{feedbackText.length}/500</span>
                      <div className="flex items-center gap-3">
                        {feedbackError && (
                          <span className="text-xs text-[#FF3366]">{feedbackError}</span>
                        )}
                        <button
                          onClick={handleFeedbackSubmit}
                          disabled={!feedbackText.trim() || feedbackSubmitting}
                          className={`flex items-center gap-2 px-4 py-2 rounded-full text-xs font-mono font-bold tracking-wider transition-all duration-300 border ${
                            feedbackSubmitting
                              ? 'bg-[#1A1A1A] border-[#1A1A1A] text-[#666666] cursor-wait'
                              : feedbackText.trim()
                                ? 'bg-[#00E5FF]/10 border-[#00E5FF]/40 text-[#00E5FF] hover:bg-[#00E5FF]/20 hover:border-[#00E5FF]/60'
                                : 'bg-[#0A0A0A] border-[#1A1A1A] text-[#444444] cursor-not-allowed'
                          }`}
                        >
                          <Send className="w-3 h-3" />
                          {feedbackSubmitting ? '提交中...' : '提交建议'}
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </motion.div>
            )}
          </motion.div>

        </div>

      </div>
    </div>
  );
}
