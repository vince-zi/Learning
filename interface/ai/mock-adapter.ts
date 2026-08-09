// ============================================================
// Interface Layer: Mock AI Provider Adapter
// 用于在没有配置任何真实 API Key 时支持脱机测试系统逻辑
// ============================================================

import type { AIProvider, ChatParams, ChatResponse, ImageAnalysisParams, ImageAnalysis } from './provider-interface'
import { AIProviderError } from './provider-interface'

function assertMockEnabled(): void {
  if (process.env.ALLOW_MOCK_AI !== 'true') {
    throw new AIProviderError(
      'Mock AI is disabled. Set ALLOW_MOCK_AI=true only for explicit local testing.',
      'mock',
      503,
      false,
    )
  }
}

export const mockAdapter: AIProvider = {
  name: 'mock',

  async chat(params: ChatParams): Promise<ChatResponse> {
    assertMockEnabled()
    console.log('[AI] Using Mock Provider Chat')
    
    let lastUserMessage = params.messages[params.messages.length - 1]?.content || ''
    // 过滤掉拼接到 user content 尾部的系统隐藏指令，防止在 Mock 复读时泄露给用户
    if (lastUserMessage.includes('[系统指令')) {
      lastUserMessage = lastUserMessage.split('[系统指令')[0].trim()
    }
    
    // 判断是否是英语测评或普通英语模块
    const isEnglish = params.systemPrompt.includes('English') || 
                      params.systemPrompt.includes('CEFR') || 
                      params.systemPrompt.includes('english')
                      
    let content = ''
    if (isEnglish) {
      content = `This is a mock AI response for explicit local testing. I received: "${lastUserMessage}".`
    } else {
      content = `【模拟回复】收到您的消息：“${lastUserMessage}”。让我们继续探讨体验！`
    }

    // 模拟一些延迟
    await new Promise((resolve) => setTimeout(resolve, 800))

    return {
      content,
      usage: {
        inputTokens: 10,
        outputTokens: 50,
      },
    }
  },

  async analyzeImage(params: ImageAnalysisParams): Promise<ImageAnalysis> {
    assertMockEnabled()
    console.log('[AI] Using Mock Provider Image Analysis')
    
    await new Promise((resolve) => setTimeout(resolve, 1000))
    
    return {
      observations: [
        '【模拟观察 1】画面的主体位于视觉中心。',
        '【模拟观察 2】光线过渡自然，曝光良好。'
      ],
      technicalAssessment: {
        exposure: '曝光准确，高光与暗部细节保留完整',
        composition: '经典的三分法构图，视觉中心明确',
        lighting: '柔和的散射光，阴影较弱',
        color: '色调温和，色彩饱和度适中'
      },
      rawResponse: '【模拟图片分析】照片看起来很棒，构图和光影控制得体。'
    }
  }
}
