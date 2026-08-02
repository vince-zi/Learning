'use client'

// ============================================================
// Celebration Bubble — 系统发现彩蛋（独立气泡）
//
// progress：旧习惯已改正的正面反馈（数据驱动，用用户真实例句）
// memory：  系统记忆回放（用户说过的真实事实，话题相关时提起）
// 金色高亮样式，区别于普通对话消息 — 像"系统发现"的小惊喜。
// ============================================================

import { motion } from 'framer-motion'
import { Sparkles, Lightbulb } from 'lucide-react'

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

function progressText(data: CelebrationData): string {
  const example = data.examples?.[0] || ''
  const typeName = (data.errorType && ERROR_TYPE_NAMES[data.errorType]) || ''
  const lead = example ? `你以前习惯说「${example}」` : '你以前常犯的一个小错误'
  return `${lead}${typeName ? `（${typeName}）` : ''}——最近几次聊天都没再犯，已经悄悄改过来了！`
}

function memoryText(data: CelebrationData): string {
  return data.value ? `对了，你上次说起过「${data.value}」——想起来了！` : ''
}

export function CelebrationBubble({ data }: { data: CelebrationData }) {
  const text = data.type === 'progress' ? progressText(data) : memoryText(data)
  if (!text) return null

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
          <div>
            <p className="text-[10px] font-mono tracking-widest text-[#C9A15D]/80 uppercase mb-1">
              {data.type === 'progress' ? '系统发现 ✨' : '记起来了'}
            </p>
            <p className="text-[13px] leading-relaxed text-text-primary">{text}</p>
          </div>
        </div>
      </div>
    </motion.div>
  )
}
