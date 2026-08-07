'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AgentMicrophone,
  AgentPlayer,
  AgentSession,
  type AgentSettingsObject,
  type AgentState,
} from '@deepgram/agents'
import { Loader2, Mic, MicOff, PhoneOff, Volume2, VolumeX, X } from 'lucide-react'
import { ensureUserIdentity } from '@/lib/user-id'

interface VoiceAgentPanelProps {
  open: boolean
  onClose: () => void
}

interface VoiceTranscript {
  id: number
  role: 'user' | 'assistant'
  content: string
}

type VoiceMode = 'idle' | 'listening' | 'thinking' | 'speaking'

const VOICE_AGENT_SETTINGS: AgentSettingsObject = {
  listen: {
    provider: {
      type: 'deepgram',
      model: 'flux-general-en',
      version: 'v2',
    },
  },
  think: {
    provider: {
      type: 'open_ai',
      model: 'gpt-4o-mini',
      temperature: 0.35,
    },
    prompt: [
      'You are Learniny, a warm English speaking coach for Chinese learners.',
      'Keep each reply short enough for a live conversation: usually one or two sentences.',
      'Ask one clear follow-up question at a time.',
      'Prioritize confidence and natural communication. Correct at most one important issue per turn.',
      'When correction is useful, first respond naturally, then briefly recast the sentence in natural English.',
      'Use simple English by default. Give a short Chinese explanation only when the learner asks or is clearly stuck.',
      'Never claim an exact CEFR level or vocabulary size from this voice call alone.',
    ].join(' '),
  },
  speak: {
    provider: {
      type: 'deepgram',
      model: 'aura-2-amalthea-en',
      speed: 0.95,
    },
  },
  greeting: 'Hi! I am your Learniny speaking partner. What would you like to talk about today?',
}

const STATUS_LABELS: Record<AgentState, string> = {
  idle: '尚未连接',
  connecting: '正在连接',
  connected: '实时语音已连接',
  reconnecting: '正在重新连接',
  disconnected: '连接已结束',
}

const MODE_LABELS: Record<VoiceMode, string> = {
  idle: '准备开始',
  listening: '正在听你说',
  thinking: '正在思考',
  speaking: 'Amalthea 正在回答',
}

function errorMessage(value: unknown): string {
  if (value instanceof Error) return value.message
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    for (const key of ['description', 'message', 'err_msg']) {
      if (typeof record[key] === 'string') return record[key]
    }
  }
  return '语音连接发生未知错误'
}

async function fetchVoiceToken(): Promise<string> {
  await ensureUserIdentity()
  const response = await fetch('/api/deepgram/token', {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
  })

  if (!response.ok) {
    let detail = '语音代理暂时不可用'
    try {
      const payload = await response.json() as { error?: string }
      if (payload.error) detail = payload.error
    } catch {
      // Keep the user-facing fallback when the server did not return JSON.
    }
    throw new Error(detail)
  }

  return response.text()
}

export function VoiceAgentPanel({ open, onClose }: VoiceAgentPanelProps) {
  const sessionRef = useRef<AgentSession | null>(null)
  const microphoneRef = useRef<AgentMicrophone | null>(null)
  const playerRef = useRef<AgentPlayer | null>(null)
  const transcriptEndRef = useRef<HTMLDivElement | null>(null)
  const transcriptIdRef = useRef(0)

  const [state, setState] = useState<AgentState>('idle')
  const [mode, setMode] = useState<VoiceMode>('idle')
  const [transcript, setTranscript] = useState<VoiceTranscript[]>([])
  const [error, setError] = useState<string | null>(null)
  const [micReady, setMicReady] = useState(false)
  const [micMuted, setMicMuted] = useState(false)
  const [outputMuted, setOutputMuted] = useState(false)

  const disposeResources = useCallback(() => {
    microphoneRef.current?.stop()
    microphoneRef.current = null
    sessionRef.current?.removeAllListeners()
    sessionRef.current?.disconnect()
    sessionRef.current = null
    playerRef.current?.dispose()
    playerRef.current = null
  }, [])

  const stop = useCallback(() => {
    disposeResources()
    setState('disconnected')
    setMode('idle')
    setMicReady(false)
    setMicMuted(false)
    setOutputMuted(false)
  }, [disposeResources])

  useEffect(() => {
    return () => disposeResources()
  }, [disposeResources])

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [transcript])

  const start = async () => {
    if (state === 'connecting' || state === 'reconnecting' || state === 'connected') return
    setError(null)
    setTranscript([])
    transcriptIdRef.current = 0

    if (!navigator.mediaDevices?.getUserMedia) {
      setError('当前浏览器不支持麦克风实时采集，请使用最新版 Chrome、Edge 或 Safari。')
      return
    }

    const player = new AgentPlayer({ sampleRate: 24_000 })
    const session = new AgentSession({
      auth: { tokenFactory: fetchVoiceToken },
      agent: VOICE_AGENT_SETTINGS,
      audio: {
        input: { encoding: 'linear16', sampleRate: 16_000 },
        output: { encoding: 'linear16', sampleRate: 24_000 },
      },
      tags: ['learniny', 'speaking-practice'],
      reconnect: {
        enabled: true,
        maxAttempts: 4,
        baseDelay: 600,
        maxDelay: 8_000,
        jitter: true,
      },
    })

    playerRef.current = player
    sessionRef.current = session

    const syncState = () => setState(session.state)
    session.on('connecting', syncState)
    session.on('connected', syncState)
    session.on('reconnecting', syncState)
    session.on('disconnected', syncState)
    session.on('settings-applied', () => setMode('listening'))
    session.on('user-started-speaking', () => {
      player.interrupt()
      setMode('listening')
    })
    session.on('agent-thinking', () => setMode('thinking'))
    session.on('agent-started-speaking', () => setMode('speaking'))
    session.on('agent-audio-done', () => setMode('listening'))
    session.on('audio', chunk => player.queue(chunk))
    session.on('conversation-text', message => {
      setTranscript(current => [
        ...current,
        {
          id: ++transcriptIdRef.current,
          role: message.role === 'assistant' ? 'assistant' : 'user',
          content: message.content,
        },
      ])
    })
    session.on('warning', warning => setError(errorMessage(warning)))
    session.on('error', agentError => setError(errorMessage(agentError)))
    session.on('sdk-error', sdkError => setError(errorMessage(sdkError)))

    try {
      await session.connect()
      if (session.state !== 'connected') {
        throw new Error('暂时无法连接语音服务，请稍后重试。')
      }

      const microphone = new AgentMicrophone(
        data => session.sendAudio(data),
        {
          sampleRate: 16_000,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      )
      microphoneRef.current = microphone
      await microphone.start()
      setMicReady(true)
    } catch (startError) {
      setError(errorMessage(startError))
      stop()
    }
  }

  const toggleMicrophone = () => {
    const microphone = microphoneRef.current
    if (!microphone) return
    if (micMuted) microphone.unmute()
    else microphone.mute()
    setMicMuted(!micMuted)
  }

  const toggleOutput = () => {
    const player = playerRef.current
    if (!player) return
    if (outputMuted) player.unmute()
    else player.mute()
    setOutputMuted(!outputMuted)
  }

  const handleClose = () => {
    stop()
    onClose()
  }

  if (!open) return null

  const active = state === 'connected' || state === 'connecting' || state === 'reconnecting'

  return createPortal((
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="voice-agent-title"
        className="flex h-[min(720px,92dvh)] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-brand-accent/25 bg-[#090B0A] shadow-[0_24px_90px_rgba(0,0,0,0.65)]"
      >
        <header className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div>
            <h2 id="voice-agent-title" className="text-base font-semibold text-white">AI 实时语音陪练</h2>
            <p className="mt-1 text-[11px] text-text-secondary">
              {STATUS_LABELS[state]} · {MODE_LABELS[mode]} · Aura-2 Amalthea
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="关闭语音陪练"
            className="rounded-full p-2 text-text-secondary transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-5">
          {transcript.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
              <div className={`flex h-20 w-20 items-center justify-center rounded-full border ${active ? 'border-brand-accent/50 bg-brand-accent/10' : 'border-white/10 bg-white/[0.03]'}`}>
                {state === 'connecting' || state === 'reconnecting' ? (
                  <Loader2 className="h-9 w-9 animate-spin text-brand-accent" />
                ) : (
                  <Mic className={`h-9 w-9 ${active ? 'text-brand-accent' : 'text-text-secondary'}`} />
                )}
              </div>
              <p className="max-w-sm text-sm leading-relaxed text-text-secondary">
                点击开始后直接说英语。你可以随时插话，AI 会停止播放并继续听你说。
              </p>
              <p className="text-[11px] text-text-secondary">应用不会保存原始录音；音频会实时发送给 Deepgram 处理。</p>
            </div>
          ) : (
            transcript.map(message => (
              <div
                key={message.id}
                className={`max-w-[86%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${message.role === 'user' ? 'ml-auto bg-brand-accent text-black' : 'mr-auto border border-white/10 bg-white/[0.04] text-white'}`}
              >
                <span className="mb-1 block text-[10px] font-mono uppercase opacity-55">
                  {message.role === 'user' ? '你' : 'Learniny'}
                </span>
                {message.content}
              </div>
            ))
          )}
          <div ref={transcriptEndRef} />
        </div>

        {error && (
          <div className="mx-5 mb-3 rounded-xl border border-brand-error/25 bg-brand-error/10 px-4 py-3 text-xs leading-relaxed text-brand-error">
            {error}
          </div>
        )}

        <footer className="flex items-center justify-center gap-3 border-t border-white/10 px-5 py-4">
          {active && (
            <>
              <button
                type="button"
                onClick={toggleMicrophone}
                disabled={!micReady}
                aria-label={micMuted ? '打开麦克风' : '静音麦克风'}
                className={`rounded-full border p-3 transition-colors disabled:opacity-40 ${micMuted ? 'border-brand-error/40 bg-brand-error/10 text-brand-error' : 'border-white/10 text-white hover:bg-white/10'}`}
              >
                {micMuted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
              </button>
              <button
                type="button"
                onClick={toggleOutput}
                aria-label={outputMuted ? '打开声音' : '关闭声音'}
                className={`rounded-full border p-3 transition-colors ${outputMuted ? 'border-brand-error/40 bg-brand-error/10 text-brand-error' : 'border-white/10 text-white hover:bg-white/10'}`}
              >
                {outputMuted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
              </button>
            </>
          )}

          <button
            type="button"
            onClick={active ? stop : start}
            className={`flex min-w-36 items-center justify-center gap-2 rounded-full px-5 py-3 text-sm font-semibold transition-colors ${active ? 'bg-brand-error text-white hover:bg-brand-error/85' : 'bg-brand-accent text-black hover:bg-brand-accent/85'}`}
          >
            {state === 'connecting' || state === 'reconnecting' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : active ? (
              <PhoneOff className="h-4 w-4" />
            ) : (
              <Mic className="h-4 w-4" />
            )}
            {state === 'connecting' || state === 'reconnecting' ? '连接中' : active ? '结束语音' : '开始语音'}
          </button>
        </footer>
      </section>
    </div>
  ), document.body)
}
