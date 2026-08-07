// ============================================================
// Interface Layer: Provider Factory
// 根据环境变量自动选择 AI 提供商
// 优先级：DEEPSEEK_API_KEY → ANTHROPIC_API_KEY → OPENAI_API_KEY → MOCK (仅显式允许)
// ============================================================

import type { AIProvider } from './provider-interface'
import { deepseekAdapter } from './deepseek-adapter'
import { anthropicAdapter } from './anthropic-adapter'
import { openaiAdapter } from './openai-adapter'
import { mockAdapter } from './mock-adapter'

export type ProviderType = 'deepseek' | 'anthropic' | 'openai' | 'mock'

function getEnvValue(name: string): string {
  return process.env[name]?.trim() || ''
}

function hasEnvValue(name: string): boolean {
  return getEnvValue(name).length > 0
}

function getProviderConfigSignature(): string {
  return [
    hasEnvValue('DEEPSEEK_API_KEY') ? 'deepseek' : '',
    hasEnvValue('ANTHROPIC_API_KEY') ? 'anthropic' : '',
    hasEnvValue('OPENAI_API_KEY') ? 'openai' : '',
  ].join('|')
}

/**
 * 获取当前配置的 AI Provider
 */
export function getAIProvider(): AIProvider {
  if (hasEnvValue('DEEPSEEK_API_KEY')) {
    console.log('[AI] Using DeepSeek provider')
    return deepseekAdapter
  }

  if (hasEnvValue('ANTHROPIC_API_KEY')) {
    console.log('[AI] Using Anthropic (Claude) provider')
    return anthropicAdapter
  }

  if (hasEnvValue('OPENAI_API_KEY')) {
    console.log('[AI] Using OpenAI provider')
    return openaiAdapter
  }

  console.warn('[AI] No AI provider configured. Mock Provider is disabled unless ALLOW_MOCK_AI=true.')
  return mockAdapter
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
      return mockAdapter
  }
}

/**
 * 检查可用的 Provider
 */
export function getAvailableProviders(): ProviderType[] {
  const providers: ProviderType[] = []
  if (hasEnvValue('DEEPSEEK_API_KEY')) providers.push('deepseek')
  if (hasEnvValue('ANTHROPIC_API_KEY')) providers.push('anthropic')
  if (hasEnvValue('OPENAI_API_KEY')) providers.push('openai')
  if (providers.length === 0) providers.push('mock')
  return providers
}

// 单例：延迟初始化；配置变化时重新选择，避免热更新后永久缓存 mock。
let _cachedProvider: AIProvider | null = null
let _cachedProviderConfigSignature: string | null = null

export function getCachedProvider(): AIProvider {
  const configSignature = getProviderConfigSignature()
  if (!_cachedProvider || _cachedProviderConfigSignature !== configSignature) {
    _cachedProvider = getAIProvider()
    _cachedProviderConfigSignature = configSignature
  }
  return _cachedProvider
}
