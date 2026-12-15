/**
 * voiceWhiteboardCoordinator.ts
 * Pure UI coordination helpers for Spec 70 T3:
 * - Post-update Voice Auto-Tab Focus & Unread Indicator (single setWhiteboardState owner in useLiveVoiceSession)
 * - Voice-Native Spoiler Regeneration (BARGE_IN before sendTextMessage on same active WS, or text-store fallback)
 */

import { useAppStore, type WhiteboardState } from '../../../store/useAppStore';
import {
  usePracticeTutorStore,
  type CopilotDockTab,
  type PracticeTutorState
} from '../../../store/usePracticeTutorStore';

export interface VoiceWhiteboardArrivalDeps {
  getTutorState?: () => {
    modality: 'text' | 'voice';
    draftInput: string;
    rightDockTab: CopilotDockTab;
    isOpen: boolean;
    isCopilotStealth: boolean;
    setRightDockTab: (tab: CopilotDockTab) => void;
    toggleOpen: (open?: boolean) => void;
  };
  getAppState?: () => {
    setHasUnreadWhiteboard: (unread: boolean) => void;
    markWhiteboardRead: () => void;
  };
}

export function handleVoiceWhiteboardArrival(
  payload: WhiteboardState | null | undefined,
  deps: VoiceWhiteboardArrivalDeps = {}
): { autoSwitched: boolean; markedUnread: boolean } {
  const appState = (deps.getAppState ?? (() => useAppStore.getState()))();
  if (!payload || payload.action === 'clear') {
    appState.markWhiteboardRead();
    return { autoSwitched: false, markedUnread: false };
  }

  const tutorState = (deps.getTutorState ?? (() => usePracticeTutorStore.getState()))();
  if (tutorState.modality === 'voice' && tutorState.draftInput.trim().length === 0) {
    if (!tutorState.isOpen && !tutorState.isCopilotStealth) {
      tutorState.toggleOpen(true);
    }
    tutorState.setRightDockTab('whiteboard');
    appState.markWhiteboardRead();
    return { autoSwitched: true, markedUnread: false };
  }

  if (tutorState.rightDockTab !== 'whiteboard') {
    appState.setHasUnreadWhiteboard(true);
    return { autoSwitched: false, markedUnread: true };
  }

  appState.markWhiteboardRead();
  return { autoSwitched: false, markedUnread: false };
}

export interface SpoilerRegenPromptParams {
  artifactTitle?: string | null;
  language?: string | null;
  similarityPercent?: number | null;
}

export function buildSpoilerRegenerationPrompt(params?: SpoilerRegenPromptParams): {
  prompt: string;
  displayText: string;
} {
  const titleHint = params?.artifactTitle ? ` («${params.artifactTitle}»)` : '';
  const langHint = params?.language ? ` на ${params.language}` : '';
  const prompt =
    `Предыдущий пример на доске${titleHint} попал под анти-спойлер защиту. ` +
    `Переделай пример для доски через update_whiteboard без спойлеров решения текущей задачи: ` +
    `покажи аналогию на полностью постороннем домене (например, com.example.shop.orders) ` +
    `либо минимальный TODO-скелет${langHint} без готовых утверждений, условий и оракулов решения.`;

  return {
    prompt,
    displayText: 'Переделать пример на доске без спойлера'
  };
}

export interface VoiceWhiteboardRegenParams extends SpoilerRegenPromptParams {
  isConnected: boolean;
  isAiSpeaking: boolean;
  isPauseHolding: boolean;
  handleInteraction: () => void;
  sendTextMessage: (text: string, displayText?: string) => void;
  getTutorStoreState?: () => Pick<PracticeTutorState, 'activeContext' | 'sendMessage'>;
}

export function regenerateWhiteboardWithVoice(
  params: VoiceWhiteboardRegenParams
): { mode: 'voice' | 'text' | 'noop'; bargedIn: boolean } {
  const { prompt, displayText } = buildSpoilerRegenerationPrompt({
    artifactTitle: params.artifactTitle,
    language: params.language,
    similarityPercent: params.similarityPercent
  });

  if (params.isConnected) {
    let bargedIn = false;
    if (params.isAiSpeaking || params.isPauseHolding) {
      params.handleInteraction();
      bargedIn = true;
    }
    params.sendTextMessage(prompt, displayText);
    return { mode: 'voice', bargedIn };
  }

  const tutorState = (params.getTutorStoreState ?? (() => usePracticeTutorStore.getState()))();
  if (tutorState.activeContext) {
    void tutorState.sendMessage(prompt, tutorState.activeContext);
    return { mode: 'text', bargedIn: false };
  }

  return { mode: 'noop', bargedIn: false };
}

export function regenerateWhiteboardWithoutSpoilerFallback(
  artifactMeta?: SpoilerRegenPromptParams
): { mode: 'voice' | 'text' | 'noop'; bargedIn: boolean } {
  return regenerateWhiteboardWithVoice({
    isConnected: false,
    isAiSpeaking: false,
    isPauseHolding: false,
    handleInteraction: () => undefined,
    sendTextMessage: () => undefined,
    ...artifactMeta
  });
}
