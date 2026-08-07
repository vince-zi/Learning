'use client';
import React, { useState, useEffect, useRef, useCallback } from "react";
import { ChevronRight, X, Check, Flame, BookOpen, Target, Loader2, ChevronDown, ChevronUp } from "lucide-react";
import { supabase } from '@/lib/db/supabase-client';
import { englishKnowledgeGraph } from '@/core/knowledge-graph/english-graph';
import { useSessionStore } from '@/store/session-store';
import { getUserId } from '@/lib/user-id';
import { LOCAL_TRANSLATION_CHALLENGES, findBestMatchingChallenge, getReviewChallenge, type ReviewChallenge } from '@/lib/review/challenges';
import { getReviewCheckpoint, isReviewDue, reviewCheckpointLabel, reviewCheckpointToStage } from '@/lib/review/state';
import { buildSelfAssessmentUpdate, SELF_ASSESSMENT_LABELS, type SelfAssessment } from '@/lib/review/self-assessment';
import { writeCache, readCache } from '@/lib/cache/local-cache';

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

function getSummaryHint(type: string): string {
  const genericSummary: Record<string, string> = {
    'grammar-tense': '过去时间点发生的动作，动词形态需同步变化。',
    'grammar-article': '单数可数名词需搭配限定词冠词修饰。',
    'grammar-preposition': '动词与介词的固定搭接逻辑。',
    'grammar-word-order': '标准英文疑问句/否定句语序结构。',
    'grammar-agreement': '第三人称单数主谓呼应变形。',
    'vocabulary-choice': '地道习惯用词与搭配选择。',
    'expression-chinglish': '摆脱中式直译，采用英文原生框架构句。',
    'expression-incomplete': '补全谓语或核心动作成分。',
  };
  return genericSummary[type] || genericSummary['expression-chinglish'];
}

function getDetailedDiagnosticClue(type: string, original: string, challengeText?: string): string {
  const targetStr = challengeText || original || '';
  const lower = targetStr.toLowerCase()

  if (/very\s+(like|love|enjoy|hate)/i.test(lower)) {
    return '中文习惯说"我很喜欢"，但英文中 very 不能直接修饰动词(like)，需要用 really 放在动词前，或用 very much 放在句尾。'
  }
  if (/open\s+the\s+(light|tv|computer)/i.test(lower) || /开(灯|电视|电脑)/.test(targetStr)) {
    return '开关电器或灯具要用 turn on / turn off，不能使用开门大门的 open / close。'
  }
  if (/close\s+the\s+(light|tv|computer)/i.test(lower) || /关(灯|电视|电脑)/.test(targetStr)) {
    return '关掉电器、电视或灯具要用 turn off / switch off，不能使用 close。'
  }
  if (/discuss\s+about/i.test(lower) || /讨论/.test(targetStr)) {
    return 'discuss 是及物动词，后面直接跟讨论的内容，不需要加多余的介词 about。'
  }
  if (/go\s+to\s+home/i.test(lower) || /回家/.test(targetStr)) {
    return 'home 在这里是副词（自带"往家走"的方向），前面不能加介词 to，直接说 go home。'
  }
  if (/listen\s+music/i.test(lower) || /听音乐/.test(targetStr)) {
    return 'listen 是不及物动词，后面听的对象必须用介词 to 粘合，即 listen to music。'
  }
  if (/(?:yesterday|last|ago)\b/i.test(lower) || /\b(go|buy|watch|finish|see|make|take)\b/i.test(lower) || /昨天|上个|年前|过去/.test(targetStr)) {
    return '句子中有表示过去的时间（如 yesterday, last week），或者动作已经发生，动词必须变身为过去式（如 go→went, buy→bought）。'
  }
  if (/I\s+not\s+(like|know|think|want)/i.test(lower)) {
    return '否定句缺少助动词，不能直接在主语后加 not，需要用 don\'t / doesn\'t + 动词原形。'
  }

  const genericHints: Record<string, string> = {
    'grammar-tense': '检查句子的时间背景——过去发生的事，动词需要使用过去式变身。',
    'grammar-article': '单数可数名词前面需要加上 a / an / the 小帽子修饰。',
    'grammar-preposition': '注意动词与介词的固定搭配（如 listen to, depend on）。',
    'grammar-word-order': '注意英文的语序结构，疑问句或否定句需要加上助动词。',
    'grammar-agreement': '第三人称单数主语（He/She/It）对应的动词尾部要变三单形式。',
    'vocabulary-choice': '这个用词不太符合英语母语者的表达习惯，换个更地道的搭词试试。',
    'expression-chinglish': '顺着中文字面直译容易产生中式英语，试着用英文习惯的主-动-宾语序表达。',
    'expression-incomplete': '句子成分不完整，检查是否漏掉了主语、动词或核心谓语成分。',
  };

  return genericHints[type] || genericHints['expression-chinglish'];
}

// 从 review_scenario 中提取中文场景部分（格式："中文场景 | English answer"）
function getScenarioDisplayText(scenario: string | null): string | null {
  if (!scenario) return null;
  const pipeIndex = scenario.lastIndexOf('|');
  if (pipeIndex === -1) return scenario;
  return scenario.slice(0, pipeIndex).trim();
}

function getStage1Answer(scenario: string | null): string | null {
  if (!scenario) return null;
  const pipeIndex = scenario.lastIndexOf('|');
  if (pipeIndex !== -1) {
    const ans = scenario.slice(pipeIndex + 1).trim();
    if (ans) return ans;
  }
  // 如果老记录没有竖线分割答案，根据中文文本在全局题库中精确匹配真正的答案！
  const allGlobalChallenges = Object.values(LOCAL_TRANSLATION_CHALLENGES).flat();
  const matched = allGlobalChallenges.find(c => scenario.includes(c.cn) || (c.cn && c.cn.length > 2 && scenario.includes(c.cn.slice(0, 4))));
  if (matched) {
    return matched.en;
  }
  return null;
}

function renderFormattedText(text: string): React.ReactNode {
  if (!text) return null;

  // Split by newlines to keep lines intact
  const lines = text.split('\n');

  return (
    <div style={{ wordBreak: 'break-word', lineHeight: '1.6' }}>
      {lines.map((line, lineIdx) => {
        const parts: React.ReactNode[] = [];
        const tokenRegex = /(<u>\*\*(.*?)\*\*<\/u>|<u>(.*?)<\/u>|~~\s*\[-\s*(.*?)\s*\]\s*~~|~~\s*(.*?)\s*~~|\*\*\s*\[\+\s*(.*?)\s*\]\s*\*\*|\*\*(.*?)\*\*)/gi;
        let lastIndex = 0;
        let match;

        while ((match = tokenRegex.exec(line)) !== null) {
          const index = match.index;
          if (index > lastIndex) {
            parts.push(line.slice(lastIndex, index));
          }

          if (match[0].startsWith('<u>**') || match[0].startsWith('<U>**')) {
            parts.push(
              <u key={index} style={{ textDecoration: 'underline', textUnderlineOffset: '3px', fontWeight: 'bold', color: tokens.teal }}>
                {match[2]}
              </u>
            );
          } else if (match[0].startsWith('<u>') || match[0].startsWith('<U>')) {
            parts.push(
              <u key={index} style={{ textDecoration: 'underline', textUnderlineOffset: '3px' }}>
                {match[3]}
              </u>
            );
          } else if (match[0].startsWith('~~[-') || match[0].startsWith('~~ [-')) {
            parts.push(
              <del key={index} style={{ textDecoration: 'line-through', color: tokens.coral, opacity: 0.85, margin: '0 2px' }}>
                {match[4]}
              </del>
            );
          } else if (match[0].startsWith('~~')) {
            parts.push(
              <del key={index} style={{ textDecoration: 'line-through', color: tokens.coral, opacity: 0.85, margin: '0 2px' }}>
                {match[5]}
              </del>
            );
          } else if (match[0].startsWith('**[+') || match[0].startsWith('** [+')) {
            parts.push(
              <strong key={index} style={{ fontWeight: 'bold', color: tokens.gold, textShadow: '0 0 8px rgba(0, 255, 157, 0.25)', margin: '0 2px' }}>
                {match[6]}
              </strong>
            );
          } else if (match[0].startsWith('**')) {
            parts.push(
              <strong key={index} style={{ fontWeight: 'bold', color: tokens.textPrimary }}>
                {match[7]}
              </strong>
            );
          }

          lastIndex = tokenRegex.lastIndex;
        }

        if (lastIndex < line.length) {
          parts.push(line.slice(lastIndex));
        }

        return (
          <div key={lineIdx} style={{ minHeight: '1.2em', marginBottom: lineIdx === lines.length - 1 ? 0 : 4 }}>
            {parts}
          </div>
        );
      })}
    </div>
  );
}

function renderAiTaskWithColors(text: string): React.ReactNode {
  if (!text) return null;
  
  // Clean duplicated nested headers in AI text
  const cleanedText = text.replace(/📌\s*【新场景挑战】\s*[:：]?/g, '');
  
  const regex = /(【新场景挑战】|Now here's a new scenario[^\n:]*|Now let's try a new scenario[^\n:]*|Now try this:|New scenario challenge:|New scenario:)/i;
  
  const match = cleanedText.match(regex);
  if (match && match.index !== undefined) {
    const splitIndex = match.index;
    const splitKey = match[0];
    const prefix = cleanedText.slice(0, splitIndex).trim();
    const suffix = cleanedText
      .slice(splitIndex + splitKey.length)
      .trim()
      .replace(/^【新场景挑战】\s*[:：]?/, '')
      .replace(/^请用英文翻译以下句子[:：]?\s*/, '')
      .replace(/^[“”"'\s]+|[“”"'\s]+$/g, '')
      .trim();
    
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {prefix && (
          <div style={{ color: tokens.textSecondary, fontSize: 13 }}>
            {renderFormattedText(prefix)}
          </div>
        )}
        <div style={{
          background: tokens.tealSoft,
          borderLeft: `3px solid ${tokens.teal}`,
          borderTopRightRadius: 8,
          borderBottomRightRadius: 8,
          padding: "12px 14px",
          color: tokens.teal,
          fontWeight: 600,
          lineHeight: 1.6,
          fontSize: 14,
        }}>
          📌 【新场景挑战】
          <div style={{ marginTop: 6, fontWeight: 'normal', color: tokens.textPrimary }}>
            {renderFormattedText(suffix)}
          </div>
        </div>
      </div>
    );
  }
  
  return (
    <div style={{
      background: tokens.tealSoft,
      borderLeft: `3px solid ${tokens.teal}`,
      borderTopRightRadius: 8,
      borderBottomRightRadius: 8,
      padding: "12px 14px",
      color: tokens.teal,
      fontWeight: 600,
      lineHeight: 1.6,
      fontSize: 14,
    }}>
      {renderFormattedText(cleanedText)}
    </div>
  );
}


const fontImport = `
  @import url('https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;9..144,500;9..144,600&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap');
`;

function getFriendlyErrorName(type: string): string {
  const names: Record<string, string> = {
    'grammar-tense': '动词时态',
    'grammar-article': '冠词使用',
    'grammar-preposition': '介词搭配',
    'grammar-word-order': '语序结构',
    'grammar-agreement': '主谓一致',
    'vocabulary-choice': '词汇搭配',
    'expression-chinglish': '中式英语',
    'expression-incomplete': '句子完整性',
    '时态 / 助动词': '时态 / 助动词',
    '介词搭配': '介词搭配',
    '时态错误': '时态错误',
    '冠词错误': '冠词错误',
    '中式英语': '中式英语',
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
  const pending = records.filter((r) => r.stage < 2);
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

function ReviewModal({ record, userId, onClose, onComplete }: { record: any, userId: string, onClose: () => void, onComplete: () => void }) {
  const [stage, setStage] = useState<0 | 1 | 2>(() => reviewCheckpointToStage(getReviewCheckpoint(record)));
  const [inputValue, setInputValue] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const isSubmittingRef = useRef(false);
  const [aiFeedback, setAiFeedback] = useState('');
  const [isError, setIsError] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');
  const [aiTask, setAiTask] = useState('');
  // 自我评价：复习完成后显示三个按钮
  const [showSelfAssessment, setShowSelfAssessment] = useState(false);
  const [selfAssessingId, setSelfAssessingId] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [showClue, setShowClue] = useState(false);
  const [attemptCount, setAttemptCount] = useState(0);
  const [showAnswer, setShowAnswer] = useState(false);
  const [currentScenario, setCurrentScenario] = useState<string | null>(record.reviewScenario);
  const [currentReviewChallenge, setCurrentReviewChallenge] = useState<ReviewChallenge | null>(
    getReviewChallenge({ review_challenge: record.reviewChallenge, review_scenario: record.reviewScenario })
  );
  const handleSubmitWithTextRef = useRef<((textToSend: string, activeSessionId?: string) => Promise<void>) | null>(null);

  const getBestAvailableScenario = () => {
    if (currentReviewChallenge?.prompt_cn) {
      return `【新场景挑战】请用英文翻译以下句子：“${currentReviewChallenge.prompt_cn}”`;
    }
    const textFromScenario = getScenarioDisplayText(currentScenario || record.reviewScenario);
    if (textFromScenario && !/开灯|关灯|light|喜欢学英语|打篮球|basketball/i.test(textFromScenario)) {
      return textFromScenario;
    }
    if (aiTask) {
      const match = aiTask.match(/“([^”]+)”/);
      if (match && match[1] && !/开灯|关灯|light/i.test(match[1])) {
        return `【新场景挑战】请用英文翻译以下句子：“${match[1]}”`;
      }
    }
    const errKey = record.errorType || 'expression-chinglish';
    const challenges = LOCAL_TRANSLATION_CHALLENGES[errKey] || LOCAL_TRANSLATION_CHALLENGES['expression-chinglish'];
    const matched = findBestMatchingChallenge(record.fixed || record.original, challenges, [], record.id);
    return `【新场景挑战】请用英文翻译以下句子：“${matched.cn}”`;
  };

  const stepDone = (idx: number) => stage > idx;

  const pendingSubmitRef = useRef<string | null>(null);

  useEffect(() => {
    let mounted = true;
    const initSession = async () => {
      setIsLoading(true);
      try {
        const res = await fetch('/api/sessions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId, module: 'english', theme: '温习: ' + record.id })
        });
        const data = await res.json();
        if (mounted && data.success) {
          setSessionId(data.session.id);
          const chatRes = await fetch('/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sessionId: data.session.id, userId, userMessage: 'I am ready to review.', isEnglish: true })
          });
          const chatData = await chatRes.json();
          if (mounted && chatData.message?.content) {
            setAiTask(chatData.message.content);
          }
          if (pendingSubmitRef.current) {
            const queuedText = pendingSubmitRef.current;
            pendingSubmitRef.current = null;
            setTimeout(() => {
              void handleSubmitWithTextRef.current?.(queuedText, data.session.id);
            }, 50);
          }
        }
      } catch (err) {
        console.error('Session init error:', err);
      } finally {
        if (mounted) setIsLoading(false);
      }
    };
    initSession();
    return () => { mounted = false; };
  }, [record.id, userId]);

  const handleSubmitWithText = useCallback(async (textToSend: string, activeSessionId?: string) => {
    const sId = activeSessionId || sessionId;
    if (isSubmittingRef.current || !textToSend.trim() || !sId) return;
    isSubmittingRef.current = true;
    setIsLoading(true);
    setAiFeedback('');
    setSuccessMessage('');
    setIsError(false);
    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          sessionId: sId, 
          userId, 
          userMessage: textToSend, 
          isEnglish: true,
          reviewStage: stage,
          reviewRecordId: record.id,
          reviewOriginalText: record.original,
          reviewCorrectedText: record.fixed,
          reviewScenario: record.reviewScenario,
          reviewChallenge: currentReviewChallenge,
        })
      });
      const data = await res.json();
      
      if (data.isResolved) {
        setInputValue('');
        setAttemptCount(0);
        setShowAnswer(false);
        setAiFeedback('');
        setIsError(false);
        if (data.resolvedStage === 1) {
          setStage(1);
          setSuccessMessage('✅ 答对啦！成功通过第一关，进入第二关。');
          if (data.newReviewScenario) {
            setCurrentScenario(data.newReviewScenario);
          }
          if (data.newReviewChallenge) {
            setCurrentReviewChallenge(getReviewChallenge({ review_challenge: data.newReviewChallenge }));
          }
          if (data.message?.content) {
            setAiTask(data.message.content);
          }
        } else if (data.resolvedStage === 2) {
          setStage(2);
          setShowSelfAssessment(true);
          setSuccessMessage('');
        }
      } else {
        setIsError(true);
        setAttemptCount(prev => prev + 1);
        setAiFeedback(data.message?.content || '💡 提示：请仔细核对单词拼写、动词时态或是否漏掉了关键修饰词。');
      }
    } catch (err) {
      setIsError(true);
      setAiFeedback('网络错误，请重试');
    } finally {
      isSubmittingRef.current = false;
      setIsLoading(false);
    }
  }, [currentReviewChallenge, record, sessionId, stage, userId]);

  useEffect(() => {
    handleSubmitWithTextRef.current = handleSubmitWithText;
    return () => {
      handleSubmitWithTextRef.current = null;
    };
  }, [handleSubmitWithText]);

  const handleSubmit = async () => {
    if (!inputValue.trim()) return;
    if (!sessionId) {
      pendingSubmitRef.current = inputValue;
      return;
    }
    handleSubmitWithText(inputValue);
  };

  const handleSelfAssessment = async (assessment: SelfAssessment) => {
    if (!record.id || selfAssessingId) return;
    setSelfAssessingId(record.id);
    const currentMastery = typeof record.mastery_level === 'number' ? record.mastery_level : 0;
    const update = buildSelfAssessmentUpdate(assessment, currentMastery);

    const saveToServer = async () => {
      const { error } = await supabase
        .from('error_records')
        .update(update)
        .eq('id', record.id)
        .eq('user_id', userId);
      if (error) throw error;
    };

    // Optimistic: update cache + close immediately
    try {
      if (navigator.onLine) {
        await saveToServer();
      } else {
        // Offline: queue for later sync
        const scopedUserId = getUserId() || userId;
        const operationId = `self-assessment:${scopedUserId}:${record.id}:${assessment}`;
        const queue = readCache<Array<{ id: string; userId?: string | null; operationId?: string; update: typeof update }>>(
          'sync_queue',
          { userId: scopedUserId },
        ) || [];
        // Dedup the same record and operation while keeping other records.
        const filtered = queue.filter(item => item.id !== record.id && item.operationId !== operationId);
        filtered.push({ id: record.id, userId: scopedUserId, operationId, update });
        writeCache('sync_queue', filtered, { userId: scopedUserId });
      }
    } catch (err) {
      console.error('[SelfAssessment] Save failed:', err);
      // Still close — don't block the user
    } finally {
      setSelfAssessingId(null);
      onComplete();
    }
  };

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        background: "#00000070",
        display: "flex",
        alignItems: "flex-end",
        zIndex: 50,
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "100%",
          maxHeight: "90vh",
          display: "flex",
          flexDirection: "column",
          background: "rgba(13, 13, 13, 0.85)",
          backdropFilter: "blur(24px)",
          WebkitBackdropFilter: "blur(24px)",
          borderTop: "1px solid rgba(255, 255, 255, 0.15)",
          borderLeft: "1px solid rgba(255, 255, 255, 0.05)",
          borderRight: "1px solid rgba(255, 255, 255, 0.05)",
          borderRadius: "32px 32px 0px 0px",
          padding: "22px 20px 28px",
          animation: "slideUp 0.28s ease-out",
          boxShadow: "0px -10px 40px rgba(0, 0, 0, 0.8)",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18 }}>
          <div style={{ fontFamily: "'Fraunces', serif", fontSize: 18, color: tokens.textPrimary }}>
            表达润色
          </div>
          <button onClick={onClose} style={{ background: "none", border: "none", color: tokens.textSecondary, cursor: "pointer" }}>
            <X size={18} />
          </button>
        </div>

        <div style={{ display: "flex", alignItems: "center", marginBottom: 22 }}>
          {["第一关 · 润色原句", "第二关 · 场景重组"].map((label, idx) => (
            <React.Fragment key={idx}>
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
                <div
                  style={{
                    width: 26,
                    height: 26,
                    borderRadius: "50%",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    background: stepDone(idx) ? tokens.gold : stage === idx ? tokens.tealSoft : "#ffffff10",
                    border: stage === idx ? `1.5px solid ${tokens.teal}` : "none",
                    color: stepDone(idx) ? "#181410" : tokens.textSecondary,
                    fontSize: 12,
                    fontWeight: 600,
                  }}
                >
                  {stepDone(idx) ? <Check size={13} /> : idx + 1}
                </div>
                <div
                  style={{
                    fontFamily: "'JetBrains Mono', monospace",
                    fontSize: 11,
                    color: stage === idx ? tokens.textPrimary : tokens.textSecondary,
                    textAlign: "center",
                    width: 74,
                  }}
                >
                  {label}
                </div>
              </div>
              {idx === 0 && (
                <div style={{ flex: 1, height: 1.5, background: stepDone(0) ? tokens.gold : tokens.divider, margin: "0 4px 18px" }} />
              )}
            </React.Fragment>
          ))}
        </div>

        {stage < 2 ? (
          <>
            {/* Scrollable Body Content */}
            <div className="scrollbar-none" style={{ flex: 1, overflowY: "auto", paddingRight: 4, marginBottom: 16 }}>
              {/* dialogue context — when and where the error happened */}
              {record.dialogueContext && (
                <div style={{ fontSize: 12, color: tokens.textSecondary, marginBottom: 10, display: 'flex', alignItems: 'center', gap: 4 }}>
                  <span style={{ opacity: 0.6 }}>💬</span>
                  <span>{record.dialogueContext}</span>
                </div>
              )}

              <div style={{ fontSize: 13, color: tokens.textSecondary, marginBottom: 8 }}>
                {stage === 0 ? "试着润色这句话：" : "场景重组 · 请在全新的场景下自然使用："}
              </div>
              <div
                style={{
                  borderRadius: 10,
                  fontSize: 15,
                  fontFamily: "Inter, sans-serif",
                  lineHeight: 1.5,
                  marginBottom: 16,
                }}
              >
                {stage === 0 ? (
                  <div style={{
                    background: tokens.surfaceCard,
                    borderRadius: 10,
                    padding: "14px 16px",
                    color: tokens.coral,
                  }}>
                    {record.original}
                  </div>
                ) : (
                  renderAiTaskWithColors(getBestAvailableScenario())
                )}
              </div>

              {/* inline grammar explanation & cognitive scaffold clue */}
              {stage === 0 ? (
                <div
                  style={{
                    background: tokens.tealSoft,
                    border: `1px solid ${tokens.teal}33`,
                    borderRadius: 8, padding: "10px 12px", marginBottom: 14,
                    fontSize: 12, color: tokens.textSecondary, lineHeight: 1.6,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>
                      <span style={{ color: tokens.teal, fontWeight: 600, marginRight: 4 }}>💡 语法攻克线索 ({getFriendlyErrorName(record.category)})</span>
                      {getSummaryHint(record.category)}
                    </span>
                    <button
                      onClick={() => setShowClue(!showClue)}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: tokens.gold,
                        fontSize: 11,
                        fontFamily: 'Inter, sans-serif',
                        fontWeight: 600,
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                        marginLeft: 8,
                        flexShrink: 0,
                      }}
                    >
                      {showClue ? '收起病因' : '💡 展开病因'}
                    </button>
                  </div>
                  {showClue && (
                    <div style={{
                      marginTop: 8,
                      padding: '8px 10px',
                      background: tokens.goldSoft,
                      borderRadius: 6,
                      color: tokens.textPrimary,
                      fontSize: 12,
                      lineHeight: 1.5,
                    }}>
                      <div>💡 错因剖析与引导：{record.explanation || getDetailedDiagnosticClue(record.category, record.original)}</div>
                      {record.fixed && record.fixed !== '待 AI 修正...' && (
                        <div style={{ marginTop: 6, paddingTop: 6, borderTop: '1px dashed rgba(255, 255, 255, 0.1)' }}>
                          {(attemptCount >= 2 || showAnswer) ? (
                            <div style={{ color: tokens.gold, fontWeight: 600 }}>
                              👉 原句润色参考：{record.fixed}
                            </div>
                          ) : (
                            <button
                              onClick={() => setShowAnswer(true)}
                              style={{
                                background: 'none',
                                border: 'none',
                                color: tokens.textSecondary,
                                fontSize: 11,
                                cursor: 'pointer',
                                padding: 0,
                                textDecoration: 'underline',
                                opacity: 0.8,
                              }}
                            >
                              💡 想不出怎么改？点击提前解锁原句润色参考
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div
                  style={{
                    background: tokens.goldSoft,
                    border: `1px solid ${tokens.gold}33`,
                    borderRadius: 8, padding: "10px 12px", marginBottom: 14,
                    fontSize: 12, color: tokens.textSecondary, lineHeight: 1.6,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ color: tokens.gold, fontWeight: 600 }}>
                      🎯 考核语法点：{getFriendlyErrorName(record.category)} (在全新语境下迁移运用)
                    </span>
                  </div>
                  <div style={{ marginTop: 6, fontSize: 12, color: tokens.textPrimary, lineHeight: 1.5 }}>
                    💡 答题要点：{getDetailedDiagnosticClue(record.category, record.original, currentReviewChallenge?.prompt_cn || getScenarioDisplayText(currentScenario || record.reviewScenario) || undefined)}
                  </div>
                  <div style={{ marginTop: 6, paddingTop: 6, borderTop: '1px dashed rgba(255, 255, 255, 0.1)' }}>
                    {(attemptCount >= 2 || showAnswer) ? (
                      <div style={{ color: tokens.gold, fontWeight: 600 }}>
                        👉 全新场景参考翻译：{currentReviewChallenge?.reference_answers[0] || getStage1Answer(currentScenario || record.reviewScenario) || "Don't forget to turn off the TV."}
                      </div>
                    ) : (
                      <button
                        onClick={() => setShowAnswer(true)}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: tokens.textSecondary,
                          fontSize: 11,
                          cursor: 'pointer',
                          padding: 0,
                          textDecoration: 'underline',
                          opacity: 0.8,
                        }}
                      >
                        💡 想不出怎么翻译？点击提前解锁全新场景参考翻译
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* 错误提示气泡：高对比珊瑚红 */}
              {aiFeedback && (
                <div style={{
                  background: tokens.coralSoft,
                  border: `1.5px solid ${tokens.coral}`,
                  color: tokens.textPrimary,
                  borderRadius: 8,
                  padding: "10px 12px",
                  marginBottom: 12,
                  fontSize: 13,
                  lineHeight: 1.5,
                }}>
                  <div>{renderFormattedText(aiFeedback)}</div>
                </div>
              )}

              {/* 成功提示气泡：高对比金色/绿色 */}
              {successMessage && (
                <div style={{
                  background: tokens.goldSoft,
                  border: `1.5px solid ${tokens.gold}`,
                  color: tokens.textPrimary,
                  borderRadius: 8,
                  padding: "10px 12px",
                  marginBottom: 12,
                  fontSize: 13,
                  lineHeight: 1.5,
                }}>
                  <span style={{ fontWeight: 'bold', color: tokens.gold }}>{successMessage}</span>
                </div>
              )}
            </div>

            {/* Pinned Input Area */}
            <div style={{ flexShrink: 0, width: "100%" }}>
              <textarea
                key={stage === 0 ? "stage-0-input" : "stage-1-input"}
                value={inputValue}
                onChange={e => setInputValue(e.target.value)}
                placeholder={stage === 0 ? "输入润色后的更地道句子..." : "在全新场景中自然作答..."}
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                disabled={!sessionId}
                onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSubmit(); } }}
                rows={3}
                style={{
                  width: "100%",
                  background: "transparent",
                  border: `1px solid ${tokens.divider}`,
                  borderRadius: 10,
                  padding: "12px 14px",
                  marginBottom: 18,
                  color: tokens.textPrimary,
                  fontSize: 14,
                  outline: 'none',
                  resize: 'none',
                  fontFamily: 'Inter, sans-serif',
                  lineHeight: 1.5,
                }}
              />
              <button
                onClick={handleSubmit}
                disabled={isLoading || !sessionId || !inputValue.trim()}
                style={{
                  width: "100%",
                  padding: "12px",
                  borderRadius: 10,
                  border: "none",
                  background: tokens.gold,
                  color: "#181410",
                  fontFamily: "Inter, sans-serif",
                  fontWeight: 600,
                  fontSize: 14,
                  cursor: "pointer",
                  display: 'flex',
                  justifyContent: 'center',
                  alignItems: 'center',
                  gap: 8,
                  opacity: (isLoading || !sessionId || !inputValue.trim()) ? 0.6 : 1,
                }}
              >
                {isLoading && <Loader2 size={16} className="animate-spin" />}
                {stage === 0 ? "完成润色，前往场景挑战" : "融会贯通，点亮此表达"}
              </button>
              <button
                onClick={onClose}
                style={{
                  width: "100%",
                  padding: "10px",
                  borderRadius: 10,
                  border: `1px solid ${tokens.divider}`,
                  background: "transparent",
                  color: tokens.textSecondary,
                  fontFamily: "Inter, sans-serif",
                  fontWeight: 500,
                  fontSize: 13,
                  cursor: "pointer",
                  marginTop: 8,
                }}
              >
                返回
              </button>
            </div>
          </>
        ) : showSelfAssessment ? (
          /* 自我评价：不认识 / 有印象 / 已掌握 */
          <div style={{ textAlign: "center", padding: "12px 0 4px" }}>
            <div
              style={{
                width: 52,
                height: 52,
                borderRadius: "50%",
                background: tokens.goldSoft,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                margin: "0 auto 14px",
              }}
            >
              <Check size={24} color={tokens.gold} />
            </div>
            <div style={{ fontFamily: "'Fraunces', serif", fontSize: 17, color: tokens.textPrimary, marginBottom: 4 }}>
              融会贯通
            </div>
            <div style={{ fontSize: 13, color: tokens.textSecondary, marginBottom: 18 }}>
              你觉得这个表达掌握得怎么样？
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {(['forgot', 'vague', 'mastered'] as SelfAssessment[]).map((assessment) => {
                const isSelected = selfAssessingId === record.id;
                const colors: Record<SelfAssessment, { bg: string; border: string; text: string }> = {
                  forgot:   { bg: `${tokens.coral}10`, border: tokens.coral, text: tokens.coral },
                  vague:    { bg: `${tokens.teal}10`, border: tokens.teal, text: tokens.teal },
                  mastered: { bg: `${tokens.gold}10`, border: tokens.gold, text: tokens.gold },
                };
                const c = colors[assessment];
                return (
                  <button
                    key={assessment}
                    onClick={() => handleSelfAssessment(assessment)}
                    disabled={isSelected}
                    style={{
                      width: "100%",
                      padding: "14px 16px",
                      borderRadius: 12,
                      border: `1.5px solid ${c.border}40`,
                      background: c.bg,
                      color: c.text,
                      fontFamily: "Inter, sans-serif",
                      fontWeight: 600,
                      fontSize: 15,
                      cursor: isSelected ? "not-allowed" : "pointer",
                      opacity: isSelected ? 0.6 : 1,
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                    }}
                  >
                    <span>{SELF_ASSESSMENT_LABELS[assessment]}</span>
                    <span style={{ fontSize: 12, opacity: 0.7, fontWeight: 400 }}>
                      {assessment === 'forgot' ? '当天再练' : assessment === 'vague' ? '明天复习' : '三天后复习'}
                    </span>
                  </button>
                );
              })}
            </div>
            <button
              onClick={onClose}
              style={{
                width: "100%",
                padding: "10px",
                borderRadius: 10,
                border: `1px solid ${tokens.divider}`,
                background: "transparent",
                color: tokens.textSecondary,
                fontFamily: "Inter, sans-serif",
                fontWeight: 500,
                fontSize: 13,
                cursor: "pointer",
                marginTop: 12,
              }}
            >
              跳过
            </button>
          </div>
        ) : (
          /* Transitional loading state while review completes */
          <div style={{ textAlign: "center", padding: "12px 0 4px" }}>
            <Loader2 size={24} className="animate-spin mx-auto mb-4" style={{ color: tokens.gold }} />
            <div style={{ fontSize: 13, color: tokens.textSecondary }}>
              正在结算...
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function ErrorCard({ record, onReview }: { record: any, onReview: () => void }) {
  const checkpoint = getReviewCheckpoint(record);
  const info = {
    label: reviewCheckpointLabel(checkpoint),
    color: checkpoint === 'mastered' ? tokens.gold : checkpoint === 'transfer' ? tokens.teal : tokens.textSecondary,
  };
  const [isExpanded, setIsExpanded] = useState(false);
  const isConquered = checkpoint === 'mastered';
  const isReviewAvailable = !isConquered && record.isDue;

  return (
    <div
      style={{
        background: tokens.surfaceCard,
        borderRadius: 12,
        padding: "14px 16px",
        marginBottom: 10,
        border: `1px solid ${tokens.divider}`,
        opacity: isConquered ? 0.75 : 1,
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
              background: isConquered ? `${tokens.gold}20` : tokens.goldSoft,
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

      {!isConquered ? (
        <>
          <div style={{ fontSize: 11, color: tokens.textSecondary, marginBottom: 4 }}>
            💡 建议更自然的说法：
          </div>
          <div style={{ fontSize: 14, color: tokens.teal, fontWeight: '600', marginBottom: 8 }}>
            {record.fixed}
          </div>
          <div style={{ fontSize: 12, color: tokens.textSecondary, opacity: 0.7, marginBottom: 12 }}>
            原本表达：{record.original}
          </div>
        </>
      ) : (
        <div style={{ marginBottom: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div style={{ fontSize: 14, color: tokens.gold, fontWeight: '600' }}>
              {record.fixed}
            </div>
            <button
              onClick={() => setIsExpanded(!isExpanded)}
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
                fontWeight: 600,
              }}
            >
              {isExpanded ? "收起" : "展开详情"}
              {isExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
            </button>
          </div>
          
          {isExpanded && (
            <div style={{ 
              marginTop: 10, 
              padding: "10px 12px", 
              background: "#ffffff04", 
              borderRadius: 8, 
              borderLeft: `2px solid ${tokens.gold}`,
              display: "flex",
              flexDirection: "column",
              gap: 8,
              animation: "slideUp 0.2s ease"
            }}>
              <div>
                <div style={{ fontSize: 11, color: tokens.textSecondary, marginBottom: 2 }}>原本表达：</div>
                <div style={{ fontSize: 13, color: tokens.textSecondary }}>{record.original}</div>
              </div>
              {record.reviewScenario && (
                <div>
                  <div style={{ fontSize: 11, color: tokens.textSecondary, marginBottom: 2 }}>第二关情景挑战：</div>
                  <div style={{ fontSize: 13, color: tokens.teal, lineHeight: 1.4 }}>
                    {getScenarioDisplayText(record.reviewScenario)}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {record.explanation && (!isConquered || isExpanded) && (
        <div style={{ fontSize: 12, color: tokens.textSecondary, lineHeight: 1.55, marginBottom: 12, borderLeft: `2px solid ${tokens.divider}`, paddingLeft: 8 }}>
          {record.explanation}
        </div>
      )}

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ fontSize: 11, color: info.color, fontFamily: "'JetBrains Mono', monospace" }}>
            ● {info.label}
          </span>
          <span style={{
            fontSize: 10,
            padding: "2px 6px",
            borderRadius: 4,
            background: record.masteryLevel > 0 ? tokens.tealSoft : tokens.goldSoft,
            color: record.masteryLevel > 0 ? tokens.teal : tokens.gold,
            fontWeight: 600,
          }}>
            掌握度 L{record.masteryLevel || 0}/3
          </span>
          {!isConquered && !record.isDue && (
            <span style={{
              fontSize: 10,
              padding: "2px 6px",
              borderRadius: 4,
              background: "#ffffff10",
              color: tokens.textSecondary,
              fontWeight: 600,
            }}>
              养成中 · {record.nextReviewLabel}
            </span>
          )}
        </div>
        {!isConquered && (
          <button
            onClick={isReviewAvailable ? onReview : undefined}
            disabled={!isReviewAvailable}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 4,
              background: "none",
              border: "none",
              color: isReviewAvailable ? tokens.teal : tokens.textSecondary,
              fontSize: 12,
              fontFamily: "Inter, sans-serif",
              fontWeight: 600,
              cursor: isReviewAvailable ? "pointer" : "not-allowed",
              opacity: isReviewAvailable ? 1 : 0.65,
            }}
          >
            {isReviewAvailable ? (checkpoint === 'transfer' ? "继续第二关" : "开始温习") : "未到复习时间"} <ChevronRight size={13} />
          </button>
        )}
      </div>
    </div>
  );
}

export function ReviewSection() {
  const { activeSection, setActiveSection } = useSessionStore();
  const [tab, setTab] = useState("all");
  const [reviewing, setReviewing] = useState<any>(null);
  const [records, setRecords] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [fetchError, setFetchError] = useState(false);

  const handleStartFocusTraining = (categoryName: string) => {
    const match = records.find(r => r.category === categoryName && r.stage < 2);
    if (match) {
      setReviewing(match);
    }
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
      const sessionIds = [...new Set(data.map(d => d.session_id).filter(Boolean))] as string[];
      let sessionMap: Record<string, any> = {};
      if (sessionIds.length > 0) {
        const { data: sessions } = await supabase.from('learning_sessions').select('id, theme, current_knowledge_node_id').in('id', sessionIds);
        if (sessions) {
          sessionMap = Object.fromEntries(sessions.map(s => [s.id, s]));
        }
      }

      const mapped = data.map(d => {
        const checkpoint = getReviewCheckpoint(d);
        const stageNum = reviewCheckpointToStage(checkpoint);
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
            ? `你在「${nodeName}」中说错了这句话 · ${dateStr}`
            : `${dateStr}的对话中说错了这句话`;
        } else {
          dialogueContext = dateStr ? `在${dateStr}的对话中说错了这句话` : '';
        }

        return {
          id: d.id,
          original: d.original_text,
          fixed: d.corrected_text || '待 AI 修正...',
          errorType: d.error_type || 'expression-chinglish',
          category: getFriendlyErrorName(d.error_type || 'grammar'),
          cefrLevel: getFriendlySeverity(d.severity),
          explanation: d.explanation || null,
          reviewScenario: d.review_scenario || null,
          reviewChallenge: getReviewChallenge({ review_challenge: d.review_challenge, review_scenario: d.review_scenario }),
          reviewCheckpoint: checkpoint,
          masteryLevel: typeof d.mastery_level === 'number' ? d.mastery_level : 0,
          nextReviewAt: d.next_review_at || null,
          isDue,
          nextReviewLabel,
          stage: stageNum,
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
        if (candidate.stage < 2 && current.stage === 2) return true;
        if (candidate.stage === 2 && current.stage < 2) return false;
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

      // 对去重后的卡片排序：到期可练置顶，未到期养成中其次，已掌握置底。
      const sorted = deduplicated.sort((a, b) => {
        if (a.stage === 2 && b.stage < 2) return 1;
        if (a.stage < 2 && b.stage === 2) return -1;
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

  const pendingCount = records.filter((r) => r.stage < 2).length;
  const masteredCount = records.filter((r) => r.stage === 2).length;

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
            学习进度
          </h1>

          {/* stats row */}
          <div style={{ display: "flex", gap: 10, marginBottom: 20 }}>
            <div style={{ flex: 1, background: tokens.surfaceCard, border: `1px solid ${tokens.divider}`, borderRadius: 12, padding: "12px 14px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 5, marginBottom: 6 }}>
                <BookOpen size={14} color={tokens.teal} />
                <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 11, color: tokens.textSecondary }}>正在积累</span>
              </div>
              <div style={{ fontSize: 24, fontFamily: "'Fraunces', serif", color: tokens.textPrimary }}>{pendingCount}</div>
            </div>
            <div style={{ flex: 1, background: tokens.surfaceCard, border: `1px solid ${tokens.divider}`, borderRadius: 12, padding: "12px 14px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 5, marginBottom: 6 }}>
                <Flame size={14} color={tokens.gold} />
                <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 11, color: tokens.textSecondary }}>已掌握</span>
              </div>
              <div style={{ fontSize: 24, fontFamily: "'Fraunces', serif", color: tokens.textPrimary }}>{masteredCount}</div>
            </div>
          </div>

          {/* progress bar */}
          {records.length > 0 && (
            <div style={{ marginBottom: 16 }}>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                <span style={{ fontSize: 11, color: tokens.textSecondary, fontFamily: "'JetBrains Mono', monospace" }}>
                  掌握进度 · {masteredCount}/{records.length}
                </span>
                <span style={{ fontSize: 11, color: tokens.gold, fontFamily: "'JetBrains Mono', monospace" }}>
                  {records.length > 0 ? Math.round((masteredCount / records.length) * 100) : 0}%
                </span>
              </div>
              <div style={{ width: "100%", height: 4, background: tokens.divider, borderRadius: 2, overflow: "hidden" }}>
                <div style={{
                  width: `${records.length > 0 ? (masteredCount / records.length) * 100 : 0}%`,
                  height: "100%",
                  background: tokens.gold,
                  borderRadius: 2,
                  transition: "width 0.5s ease",
                }} />
              </div>
            </div>
          )}

          {/* tabs */}
          <div style={{ display: "flex", gap: 4, background: tokens.surfaceCard, border: `1px solid ${tokens.divider}`, borderRadius: 10, padding: 4, marginBottom: 16 }}>
            {[
              { key: "all", label: "积累的表达" },
              { key: "focus", label: "专项特训" },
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
                {/* 旧习惯复发：独一档置顶（已改掉又出现，值得警觉） */}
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
                        ⚠️ 旧习惯复发
                      </div>
                      <div style={{ fontSize: 12, color: tokens.textSecondary, lineHeight: 1.6 }}>
                        你以前已经改掉了这些表达习惯，最近又出现了——值得注意，重新顺一遍就稳了。
                      </div>
                    </div>
                    {records.filter(r => r.regressedAt).map((r) => (
                      <ErrorCard key={r.id} record={r} onReview={() => setReviewing(r)} />
                    ))}
                  </div>
                )}
                {/* 普通错题 */}
                {records.filter(r => !r.regressedAt).map((r) => (
                  <ErrorCard key={r.id} record={r} onReview={() => setReviewing(r)} />
                ))}
              </>
            ) : (
              <div style={{ textAlign: 'center', color: tokens.textSecondary, marginTop: 40, fontSize: 14 }}>
                <div style={{ marginBottom: 16 }}>暂无积累的表达，多开启几次对话练习吧！</div>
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
                        {g.count} 个表达待熟练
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
                    开始特训
                  </button>
                </div>
              ))
            ) : (
              <div style={{ textAlign: 'center', color: tokens.textSecondary, marginTop: 40, fontSize: 14 }}>
                <div style={{ marginBottom: 16 }}>暂无专项特训内容。</div>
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

        {reviewing && (
          <ReviewModal
            key={reviewing.id}
            record={reviewing}
            userId={getUserId() || ''}
            onClose={() => setReviewing(null)}
            onComplete={() => {
              setReviewing(null);
              void fetchRecords({ silent: true });
            }}
          />
        )}
      </div>
    </div>
  );
}
