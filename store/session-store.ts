// ============================================================
// Store: Session State Management (Zustand)
// 管理当前学习会话的客户端状态
// ============================================================

import { create } from 'zustand'
import type { LearningSession, Message, Photo, PracticeTask, Discovery, ModuleType } from '../core/models/session'
import type { Recommendation, ReviewItem, WeakPoint } from '../engine/learning/recommendation-engine'

// ============================================================
// Bootstrap data shape (returned by /api/bootstrap)
// ============================================================
export interface BootstrapState {
  userId: string | null;
  pendingReviewCount: number;
  dueReviewCount: number;
  weakPoints: WeakPoint[];
  dueReviews: ReviewItem[];
  pendingNode: { nodeId: string; label: string } | null;
  lastSessionId: string | null;
  lastSessionTheme: string | null;
  hasActiveGoal: boolean;
  totalCompletedSessions: number;
  cefrLevel: string | null;
  recommendation: (Recommendation & {
    alternatives?: Recommendation[];
    summary?: string;
  }) | null;
  loaded: boolean;
  loading: boolean;
  error: string | null;
}

export type NetworkStatus = 'online' | 'offline' | 'slow';

export interface SessionStore {
  // --- 模块 ---
  module: ModuleType
  setModule: (module: ModuleType) => void

  // --- SPA active section ---
  activeSection: 'home' | 'practice' | 'discovery' | 'review' | 'profile'
  setActiveSection: (section: 'home' | 'practice' | 'discovery' | 'review' | 'profile') => void

  // --- 启动预加载 ---
  bootstrap: BootstrapState
  setBootstrap: (bootstrap: Partial<BootstrapState>) => void

  // --- 网络状态 ---
  networkStatus: NetworkStatus
  setNetworkStatus: (status: NetworkStatus) => void

  // --- 上次会话（快速恢复） ---
  lastSessionId: string | null
  setLastSessionId: (id: string | null) => void

  // --- 会话 ---
  session: LearningSession | null
  setSession: (session: LearningSession | null) => void
  updateSession: (updates: Partial<LearningSession>) => void
  
  // --- 照片 ---
  photos: Photo[]
  addPhoto: (photo: Photo) => void
  currentPhotoIndex: number
  setCurrentPhotoIndex: (index: number) => void
  
  // --- 消息 ---
  messages: Message[]
  addMessage: (message: Message) => void
  setMessages: (messages: Message[]) => void
  
  // --- 任务 ---
  currentTask: PracticeTask | null
  setCurrentTask: (task: PracticeTask) => void
  clearCurrentTask: () => void
  
  // --- 发现 ---
  discoveries: Discovery[]
  addDiscovery: (discovery: Discovery) => void
  
  // --- 加载状态 ---
  isThinking: boolean
  setThinking: (thinking: boolean) => void
  isUploading: boolean
  setUploading: (uploading: boolean) => void
  error: string | null
  setError: (error: string | null) => void
  
  // --- 流程状态 ---
  phase: 'welcome' | 'first_round' | 'reshoot_task' | 'waiting_reshoot' | 'second_round' | 'discovery' | 'completed'
  setPhase: (phase: SessionStore['phase']) => void
  
  // --- 星图 3D 及选择状态 ---
  is3DMode: boolean
  setIs3DMode: (is3DMode: boolean) => void
  selectedNodeId: string | null
  setSelectedNodeId: (nodeId: string | null) => void

  // --- 发现总结弹窗 ---
  summaryData: any | null
  setSummaryData: (summaryData: any | null) => void

  // --- 轻松模式（关闭粒子特效） ---
  isLiteMode: boolean
  setLiteMode: (lite: boolean) => void

  // --- 对话进行中（控制导航栏显隐） ---
  activeChatSessionId: string | null
  setActiveChatSessionId: (id: string | null) => void

  // --- 重置 ---
  resetSession: () => void
}

export const useSessionStore = create<SessionStore>((set) => ({
  activeSection: 'home',
  setActiveSection: (activeSection) => set({ activeSection }),

  module: 'english',
  setModule: (module) => set({ module }),

  // --- 启动预加载 ---
  bootstrap: {
    userId: null,
    pendingReviewCount: 0,
    dueReviewCount: 0,
    weakPoints: [],
    dueReviews: [],
    pendingNode: null,
    lastSessionId: null,
    lastSessionTheme: null,
    hasActiveGoal: false,
    totalCompletedSessions: 0,
    cefrLevel: null,
    recommendation: null,
    loaded: false,
    loading: false,
    error: null,
  },
  setBootstrap: (partial) =>
    set((state) => ({ bootstrap: { ...state.bootstrap, ...partial } })),

  // --- 网络状态 ---
  networkStatus: 'online',
  setNetworkStatus: (networkStatus) => set({ networkStatus }),

  // --- 上次会话 ---
  lastSessionId: null,
  setLastSessionId: (lastSessionId) => {
    // Persist to localStorage for next cold start
    if (typeof window !== 'undefined') {
      if (lastSessionId) {
        localStorage.setItem('learniny_last_session_id', lastSessionId);
      } else {
        localStorage.removeItem('learniny_last_session_id');
      }
    }
    set({ lastSessionId });
  },

  is3DMode: false,
  setIs3DMode: (is3DMode) => set({ is3DMode }),
  selectedNodeId: null,
  setSelectedNodeId: (selectedNodeId) => set({ selectedNodeId }),

  summaryData: null,
  setSummaryData: (summaryData) => set({ summaryData }),

  // Default lite mode ON for new users — prevents Three.js download until user opts in
  activeChatSessionId: null,
  setActiveChatSessionId: (activeChatSessionId) => set({ activeChatSessionId }),

  isLiteMode: typeof window === 'undefined' || localStorage.getItem('learniny_lite_mode') !== '0',
  setLiteMode: (lite) => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('learniny_lite_mode', lite ? '1' : '0');
    }
    set({ isLiteMode: lite });
  },

  session: null,
  setSession: (session) => set({ session }),
  updateSession: (updates) =>
    set((state) => ({
      session: state.session ? { ...state.session, ...updates } : null,
    })),

  photos: [],
  addPhoto: (photo) =>
    set((state) => ({ photos: [...state.photos, photo] })),
  currentPhotoIndex: 0,
  setCurrentPhotoIndex: (index) => set({ currentPhotoIndex: index }),

  messages: [],
  addMessage: (message) =>
    set((state) => ({ messages: [...state.messages, message] })),
  setMessages: (messages) => set({ messages }),

  currentTask: null,
  setCurrentTask: (task) => set({ currentTask: task }),
  clearCurrentTask: () => set({ currentTask: null }),

  discoveries: [],
  addDiscovery: (discovery) =>
    set((state) => ({ discoveries: [...state.discoveries, discovery] })),

  isThinking: false,
  setThinking: (thinking) => set({ isThinking: thinking }),
  isUploading: false,
  setUploading: (uploading) => set({ isUploading: uploading }),
  error: null,
  setError: (error) => set({ error }),

  phase: 'welcome',
  setPhase: (phase) => set({ phase }),

  resetSession: () =>
    set((state) => ({
      session: null,
      photos: [],
      messages: [],
      currentTask: null,
      discoveries: [],
      isThinking: false,
      isUploading: false,
      error: null,
      phase: 'welcome',
      currentPhotoIndex: 0,
      summaryData: null,
      // Keep module selection and bootstrap data across sessions
      module: state.module,
      bootstrap: state.bootstrap,
      networkStatus: state.networkStatus,
    })),
}))
