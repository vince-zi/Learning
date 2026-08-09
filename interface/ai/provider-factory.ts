// ============================================================
// Interface Layer: Provider Factory
// 根据环境变量自动选择 AI 提供商
// 优先级：DEEPSEEK_API_KEY → ANTHROPIC_API_KEY → OPENAI_API_KEY → MOCK (Fallback)
// ============================================================

import type { AIProvider } from './provider-interface'
import { AIProviderError } from './provider-interface'
import { deepseekAdapter } from './deepseek-adapter'
import { anthropicAdapter } from './anthropic-adapter'
import { openaiAdapter } from './openai-adapter'
import { mockAdapter } from './mock-adapter'

export type ProviderType = 'deepseek' | 'anthropic' | 'openai' | 'mock'

function isMockExplicitlyEnabled(): boolean {
  return process.env.ALLOW_MOCK_AI === 'true'
}

function noProviderConfiguredError(): AIProviderError {
  return new AIProviderError(
    'No real AI provider is configured. Set DEEPSEEK_API_KEY, ANTHROPIC_API_KEY, or OPENAI_API_KEY.',
    'configuration',
    503,
    false,
  )
}

/**
 * 获取当前配置的 AI Provider
 */
export function getAIProvider(): AIProvider {
  if (process.env.DEEPSEEK_API_KEY) {
    console.log('[AI] Using DeepSeek provider')
    return deepseekAdapter
  }

  if (process.env.ANTHROPIC_API_KEY) {
    console.log('[AI] Using Anthropic (Claude) provider')
    return anthropicAdapter
  }

  if (process.env.OPENAI_API_KEY) {
    console.log('[AI] Using OpenAI provider')
    return openaiAdapter
  }

  if (isMockExplicitlyEnabled()) {
    console.warn('[AI] ALLOW_MOCK_AI=true; using the Mock Provider for explicit local testing.')
    return mockAdapter
  }

  throw noProviderConfiguredError()
}

/**
 * 获取指定类型的 Provider
 */
export function getProviderByType(type: ProviderType): AIProvider {
  switch (type) {
    case 'deepseek':
      return deepseekAdapter
    case 'anthropic':
      return anthropicAdapter
    case 'openai':
      return openaiAdapter
    case 'mock':
      if (!isMockExplicitlyEnabled()) throw noProviderConfiguredError()
      return mockAdapter
  }
}

/**
 * 检查可用的 Provider
 */
export function getAvailableProviders(): ProviderType[] {
  const providers: ProviderType[] = []
  if (process.env.DEEPSEEK_API_KEY) providers.push('deepseek')
  if (process.env.ANTHROPIC_API_KEY) providers.push('anthropic')
  if (process.env.OPENAI_API_KEY) providers.push('openai')
  if (isMockExplicitlyEnabled()) providers.push('mock')
  return providers
}

// 单例：延迟初始化
let _cachedProvider: AIProvider | null = null
let _cachedSignature = ''

function getProviderConfigSignature(): string {
  return [
    Boolean(process.env.DEEPSEEK_API_KEY),
    Boolean(process.env.ANTHROPIC_API_KEY),
    Boolean(process.env.OPENAI_API_KEY),
    isMockExplicitlyEnabled(),
  ].join(':')
}

export function getCachedProvider(): AIProvider {
  const signature = getProviderConfigSignature()
  if (!_cachedProvider || signature !== _cachedSignature) {
    _cachedProvider = getAIProvider()
    _cachedSignature = signature
  }
  return _cachedProvider
}
