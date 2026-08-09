'use client'

// ============================================================
// Celebration Bubble — 系统发现彩蛋（独立气泡）
//
// progress：旧习惯已改正的正面反馈（数据驱动，用用户真实例句）
// memory：  系统记忆回放（用户说过的真实事实，话题相关时提起）
// 金色高亮样式，区别于普通对话消息 — 像"系统发现"的小惊喜。
// ============================================================

import { motion } from 'framer-motion'
import { ArrowRight, Sparkles, Lightbulb } from 'lucide-react'

const ERROR_TYPE_NAMES: Record<string, string> = {
  'grammar-tense': '时态',
  'grammar-article': '冠词',
  'grammar-preposition': '介词搭配',
  'grammar-word-order': '语序',
  'grammar-agreement': '主谓一致',
  'vocabulary-choice': '词汇搭配',
  'expression-chinglish': '中式表达',
  'expression-incomplete': '句子完整性',
}

export interface CelebrationData {
  id: string
  type: 'progress' | 'memory'
  errorType?: string
  examples?: string[]
  key?: string
  value?: string
}

interface CelebrationBubbleProps {
  data: CelebrationData
  onContinue?: () => void
  onEndSession?: () => void
  isEndingSession?: boolean
}

function progressText(data: CelebrationData): string {
  const example = data.examples?.[0] || ''
  const typeName = (data.errorType && ERROR_TYPE_NAMES[data.errorType]) || ''
  const lead = example ? `你以前习惯说「${example}」` : '你以前常犯的一个小错误'
  return `${lead}${typeName ? `（${typeName}）` : ''}——最近几次聊天都没再犯，已经悄悄改过来了！`
}

function memoryText(data: CelebrationData): string {
  return data.value ? `对了，你上次说起过「${data.value}」——想起来了！` : ''
}

export function CelebrationBubble({
  data,
  onContinue,
  onEndSession,
  isEndingSession = false,
}: CelebrationBubbleProps) {
  const text = data.type === 'progress' ? progressText(data) : memoryText(data)
  if (!text) return null

  const showSessionActions = data.type === 'progress' && onContinue && onEndSession

  return (
    <motion.div
      initial={{ opacity: 0, y: 8, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      className="flex justify-center w-full my-3"
    >
      <div className="relative max-w-[90%] md:max-w-[80%] px-4 py-3 rounded-2xl bg-[#C9A15D]/8 border border-[#C9A15D]/30 shadow-[0_0_24px_rgba(201,161,93,0.08)]">
        <div className="flex items-start gap-2.5">
          {data.type === 'progress' ? (
            <Sparkles className="w-4 h-4 text-[#C9A15D] shrink-0 mt-0.5" />
          ) : (
            <Lightbulb className="w-4 h-4 text-[#C9A15D] shrink-0 mt-0.5" />
          )}
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-mono tracking-widest text-[#C9A15D]/80 uppercase mb-1">
              {data.type === 'progress' ? '系统发现 ✨' : '记起来了'}
            </p>
            <p className="text-[13px] leading-relaxed text-text-primary">{text}</p>
            {showSessionActions ? (
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={onContinue}
                  className="rounded-full border border-white/10 px-3 py-1.5 text-[11px] font-medium text-text-secondary transition-colors hover:border-[#C9A15D]/40 hover:text-[#C9A15D]"
                >
                  继续聊天
                </button>
                <button
                  type="button"
                  onClick={onEndSession}
                  disabled={isEndingSession}
                  className="flex items-center gap-1 rounded-full bg-[#C9A15D] px-3 py-1.5 text-[11px] font-semibold text-black transition-transform hover:scale-[1.02] disabled:cursor-wait disabled:opacity-60"
                >
                  {isEndingSession ? '正在生成回顾…' : '结束本轮并查看成长'}
                  {!isEndingSession ? <ArrowRight className="h-3 w-3" /> : null}
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </motion.div>
  )
}
